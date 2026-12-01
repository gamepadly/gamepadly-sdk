# Security Policy

## Hardware & Browser Safety Guarantees

`@gamepadly/sdk` adheres strictly to read-only, user-consented browser APIs:

1. **Read-Only Hardware Access**: Never writes firmware, NVRAM, or permanent calibration tables to connected controllers.
2. **Hardware Actuator Protection**:
   - Switch Pro HD Rumble amplitudes are clamped to `<= 0.85` and always terminate with a neutral silence packet (`00 01 40 40`).
   - DualSense adaptive triggers, lightbar, legacy rumble, Switch Pro HD Rumble, and Gamepad API actuators are forcibly reset on `dispose()`, `pagehide`, and `beforeunload`.
   - DualSense built-in speaker audio is emitted mono-safe across Ch0 + Ch1.
3. **Chrome Local Network Access (LNA) Compliance**:
   - Never probes `127.0.0.1` automatically on page load.
   - All `Gamepadly Link` requests require explicit user gesture invocation and send `targetAddressSpace: 'loopback'`.
4. **No Trademark Assets & Zero GPL Dependencies**: Pure TypeScript, MIT licensed, zero third-party runtime dependencies.

## Reporting a Vulnerability

Please report security issues privately via GitHub Security Advisories on `gamepadly/gamepadly-sdk` or email `security@gamepadly.com`.
