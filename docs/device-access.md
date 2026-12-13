# Device access and acceptance

[简体中文](device-access-zh.md) · [Usage](../README.md)

`0.1.0-dev.3` separates pairing from the DSH owner session. Only local owner access is enabled by default. Without an HTTPS device gateway, Settings shows local access only. No additional listener starts.

## Optional phone configuration

Prepare a matching TLS certificate already trusted by the phone. Replace the example address and files with your own. Back up the Web profile, merge this entry into `$DSH_HOME/profiles/web/cordis.patch.yml` and restart DSH Web. Keep DSH on loopback. The device listener accepts only a specific loopback or private IPv4 address and requires HTTPS. Never give restricted devices a DSH login link.

```yaml
- id: weave
  config:
    mobile:
      gateway:
        bind: 192.168.1.50
        port: 3443
        origin: https://weave.example.test:3443
        certFile: /absolute/path/cert.pem
        keyFile: /absolute/path/key.pem
```

1. In the local owner session use Settings → Devices → Pair device. Choose a name and grants. Invitations expire in five minutes by default and work once.
2. Visit the `/weave/pair/` URL from Settings, verify the site and certificate and enter the code. Secure browser cookies hold credentials. Access lasts 15 minutes by default. Refresh rotates credentials each time with a 30-day maximum.
3. Revoke access in Settings. The server also terminates active progress streams and rejects old credentials on reads or refresh. Already viewed or copied content cannot be remotely erased.

Each grant covers a resource category. Task read includes all comparisons, drafts and citations. Submission also permits editing and stopping tasks. Reports include the private inbox. Management adds routine edits. Chat includes existing conversations and model use. Memory grants read and write access to preferences, notes and the glossary. Speech is a separate choice. Grant only the needed categories.

## W11 and W12 automated acceptance

2026-12-13, revisions `9b6e521` and `2e75b1d`. macOS arm64, Node `26.15.0` and DSH `0.3.0-rc.1`. Archive SHA-256 `bdbd58fe96168d008ded134be6ac1dd282e24c38041187cbfa01698c6147b6eb`. Use OpenSSL, Chrome, Python Playwright and local SenseVoice with generated synthetic clips. These commands exited 0.

```sh
pnpm typecheck
pnpm test
pnpm probe
pnpm pack:plugin
python3 tests/e2e/demo/devices.py
python3 tests/e2e/demo/assistant.py --audio
```

73 tests passed. T04 and T18 used real loopback TLS and a disposable test certificate for invite replay, rotation, revocation, stream termination, authorization denial and competing edits. T17 used separate Chrome contexts for a mobile-sized submission, desktop retrieval and isolation when a different task was cancelled. T02 used a simulated microphone and real local recognition. Manual correction displayed 20:00 and draft only. Confirmation did not send. No physical phone, public or LAN certificate deployment was verified. T13 remains environment-specific. This record does not approve M1.
