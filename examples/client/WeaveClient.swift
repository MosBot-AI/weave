import Foundation
import Security

// The example never persists browser credentials. Test-only trust targets one
// ephemeral certificate in this process, never the machine trust store.
final class WeaveTransport: NSObject, URLSessionTaskDelegate {
    private let testCA: Data?
    init(testCA: Data? = nil) {
        self.testCA = testCA
    }

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        urlSession(session, didReceive: challenge, completionHandler: completionHandler)
    }

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        guard let testCA, challenge.protectionSpace.host == "127.0.0.1",
              let trust = challenge.protectionSpace.serverTrust,
              let cert = SecCertificateCreateWithData(nil, testCA as CFData) else {
            return completionHandler(.performDefaultHandling, nil)
        }
        var evaluation: CFError?
        guard SecTrustSetAnchorCertificates(trust, [cert] as CFArray) == errSecSuccess,
              SecTrustSetAnchorCertificatesOnly(trust, true) == errSecSuccess,
              SecTrustEvaluateWithError(trust, &evaluation) else {
            if let error = evaluation {
                FileHandle.standardError.write(Data("Test TLS validation failed: \(CFErrorGetCode(error))\n".utf8))
            }
            return completionHandler(.cancelAuthenticationChallenge, nil)
        }
        completionHandler(.useCredential, URLCredential(trust: trust))
    }
}

enum ClientError: Error { case invalid, status(Int), missingEvent }

struct WeaveClient {
    let origin: String
    let session: URLSession
    let transport: WeaveTransport

    init(origin: String, testCA: Data? = nil) throws {
        guard let url = URL(string: origin), url.scheme == "https", url.host != nil,
              url.path.isEmpty, url.user == nil, url.password == nil,
              url.query == nil, url.fragment == nil else { throw ClientError.invalid }
        self.origin = origin
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 12
        config.timeoutIntervalForResource = 30
        config.httpCookieAcceptPolicy = .always
        transport = WeaveTransport(testCA: testCA)
        session = URLSession(configuration: config, delegate: transport, delegateQueue: nil)
    }

    private func request(_ path: String) throws -> URLRequest {
        guard path.hasPrefix("/"), let url = URL(string: origin + "/api/v1/weave" + path) else {
            throw ClientError.invalid
        }
        var request = URLRequest(url: url)
        request.setValue(origin, forHTTPHeaderField: "Origin")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        return request
    }

    func json(_ path: String, body: [String: Any]? = nil, key: UUID = UUID()) async throws -> [String: Any] {
        var req = try request(path)
        if let body {
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.setValue(key.uuidString, forHTTPHeaderField: "Idempotency-Key")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await session.data(for: req, delegate: transport)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(code) else { throw ClientError.status(code) }
        guard let result = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw ClientError.invalid
        }
        return result
    }

    func next(cursor: Int) async throws -> Int {
        let req = try request(WeaveRoutes.events + "?cursor=\(cursor)")
        let (bytes, response) = try await session.bytes(for: req, delegate: transport)
        defer { bytes.task.cancel() }
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw ClientError.status(code) }
        for try await line in bytes.lines {
            if line == "event: reset" {
                let snapshot = try await json(WeaveRoutes.snapshot)
                guard let fresh = snapshot["cursor"] as? Int else { throw ClientError.invalid }
                return fresh
            }
            if line.hasPrefix("data: "), let item = try JSONSerialization.jsonObject(
                with: Data(line.dropFirst(6).utf8)) as? [String: Any], let value = item["cursor"] as? Int {
                return value
            }
        }
        throw ClientError.missingEvent
    }
}

@main
struct Smoke {
    static func main() async {
        do { try await verify() }
        catch {
            let failure = error as NSError
            let summary = (error as? ClientError).map { String(describing: $0) } ?? String(failure.code)
            FileHandle.standardError.write(Data("Swift verification failed (\(summary))\n".utf8))
            exit(1)
        }
    }

    static func verify() async throws {
        guard CommandLine.arguments.count >= 2, let invitation = readLine(), !invitation.isEmpty else {
            throw ClientError.invalid
        }
        let fixture = try CommandLine.arguments.dropFirst(2).first.map { try Data(contentsOf: URL(fileURLWithPath: $0)) }
        let client = try WeaveClient(origin: CommandLine.arguments[1], testCA: fixture)
        defer { client.session.invalidateAndCancel() }
        _ = try await client.json(WeaveRoutes.pair, body: ["code": invitation])
        print("Paired")
        _ = try await client.json(WeaveRoutes.rotate, body: [:])
        let snapshot = try await client.json(WeaveRoutes.snapshot)
        guard let cursor = snapshot["cursor"] as? Int else { throw ClientError.invalid }
        let draft = try await client.json(WeaveRoutes.createDraft, body: [
            "text": "Compare A1 prices",
            "previous": ["locator":"old", "quote":"A1: price 12 CNY."],
            "current": ["locator":"new", "quote":"A1: price 15 CNY."]
        ])
        guard let raw = draft["draft_id"] as? String, let id = UUID(uuidString: raw),
              let revision = draft["revision"] as? Int else { throw ClientError.invalid }
        let receipt = try await client.json(WeaveRoutes.commit(id), body: ["expected_revision":revision])
        print("Submitted")
        let first = try await client.next(cursor: cursor)
        let second = try await client.next(cursor: first)
        let restored = try await client.next(cursor: Int.max / 1024)
        guard receipt["task_id"] != nil, first > cursor, second > first, restored >= second else {
            throw ClientError.missingEvent
        }
        print("PASS Swift pairing, rotation, submit, SSE reconnect and reset")
    }
}
