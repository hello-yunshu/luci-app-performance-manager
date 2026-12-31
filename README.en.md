# luci-app-performance-manager

[中文](README.md) | **English**

<p align="center">
  <img src="logo.png" alt="OpenWrt Performance Manager" width="480">
</p>

<p align="center">
  <strong>A capability-first, topology-aware, transactional performance control plane for OpenWrt</strong>
</p>

<p align="center">
  OpenWrt Performance Manager first discovers the capabilities already present in OpenWrt, drivers and the platform, then resolves Topology / TargetRef / Path / Workload. A legitimate Action only exists after passing Policy, Compatibility, Locks and Health Guard checks, and is executed through a closed loop of transactions, read-back, health verification and rollback. It is not a sysctl preset bundle, and it never replaces native providers when OpenWrt already has a mature implementation.
</p>

---

## Features

- **Capability-first**: stable TargetRef so long-lived policies never bind to `eth0`; PPPoE / VPN scenarios resolve the real underlay first
- **Topology-aware**: route / policy-route evidence and rtnl events feed the topology, path and workload model
- **Native Packet Steering**: discover / observe / respect OpenWrt's native implementation, never rewrite the algorithm
- **NIC offload protection**: observe / protect, compatible with OpenClash / PassWall / HomeProxy / SQM / qosify / mwan3 / pbr / VPN / Docker discovery
- **Hyper-V safe policy**: conservative `hv_netvsc` 1024 ring floor with boot / device / topology replay
- **Telemetry + Health Guard**: evidence/confidence Analyzer, baseline-relative health gate, resource locks, durable pending markers, verified rollback and a real monotonic commit-confirm engine
- **Phase-7 benchmark orchestration**: irqbalance, backlog/budget, buffers, busy poll, tx queue, coalescing, CC, qdisc, SFO/HFO/SFE and CPU governor; providers run only when an exact reversible contract exists
- **Controlled A/B truthfulness**: persisted control evidence → one-variable transactional candidate → candidate evidence → verified rollback → result persistence → optional Rill outcome; missing/invalid evidence never becomes `validated=true`
- **Rill Runtime v3 Smart Decision**: an external `rill-runtime` ranks a stable feature vector; Core owns the unified Conservative/Assisted selector, safe allowlist, `pm.noop`, confidence, drift and cooldown gates, and never delegates actuation authority
- **Smart Approval**: no active grant by default; an explicit 30-minute temporary grant under Authorization and endpoints starts controlled experiments immediately, even outside the maintenance window, while daily budget, failure cooldown, low-traffic, health, endpoint and rollback guards remain in force
- **Smart Autopilot**: no active grant by default; explicit consent under Authorization and endpoints with exact action/target binding, maintenance window, low-traffic gate and safe allowlist. Legacy `assisted_auto` is migration input, not an authorization grant
- **Multi-platform guidance**: generic x86, Hyper-V and KVM (including Proxmox VE guest guidance)
- **Companion Agent**: an explicit LAN/WAN iperf3 endpoint tool with no router-mutation authority
- **LuCI Supported-first UI** with Simplified Chinese translation

## Safety invariants

- Core has no hard dependency on LuCI / rpcd / Rill and runs standalone
- Rill accepts only the root Core peer over a bounded stdin/stdout subprocess transport (protocol v3), cannot execute commands and cannot write UCI / sysctl / firewall
- Direct apply uses a fixed safe Action allowlist; benchmark-class actions are never silently promoted into direct writes
- Existing user / external / preexisting state takes precedence; uninstall restores only a current PM-owned runtime lease and never stale-rolls back over live drift
- Transactions verify read-back and baseline-relative health; a failed restore is recorded as a failure, not a successful rollback
- Ordinary telemetry and topology refreshes stay in tmpfs; persistent history is bounded
- Passive / health benchmark observations remain `validated=false`; only genuine validated outcomes update Rill learning

## Measurement caliber v2 (sampling only)

Controlled A/B latency sampling is fixed at 50 ICMP requests, 200 ms interval, a 2000 ms warm-up
discard after iperf starts, and at least 30 valid in-window samples; p95 uses nearest rank.
The `candidate p95 / control p95 <= 1.10` gate is **unchanged**; v2 only reduces sampling noise.
Evidence with fewer than 30 samples or no warm-up field is invalid, and v1/v2 samples cannot be
mixed inside one evidence group. `50` requests and `200 ms` are fixed product values (the schema
uses `const`; the Core ingest returns `loaded-latency-caliber-mismatch` for any other pair). The
built-in loopback endpoint uses the same caliber and is built with the unified package for every
24.10.8 / 25.12.6 target.

## Release scope

<!-- release-version:start -->
Current version: [v1.1.3](https://github.com/hello-yunshu/luci-app-performance-manager/releases/tag/v1.1.3)
<!-- release-version:end -->

The release scope is the **stable base source candidate** only, **non-promotable**:

- PM 2.0 autonomous planning is **`NOT_COMPLETE`**: the v2 tail-latency ratio is **1.121 > 1.10**, and the Plan chain is **BLOCKED**; this is not a PM 2.0 completion or Stable release claim;
- the `flow_offloading` automatic capability stays disabled;
- the Rill Runtime keeps the `pm.noop` default and autonomous capabilities are not promoted;
- tail latency (82–84 ms near the shaping queue ceiling) is a known limitation; the `candidate p95 / control p95 <= 1.10` gate is unchanged;
- CI builds the unified package with `NO_DEPS=1`, which skips rebuilding the dependency closure in the same step; the package contains Core, LuCI, Rill glue and the loopback endpoint, and the artifact payload and dependency declarations remain complete and are verified by `verify_apks.py`.

## Installation

Configure the [unified package feed](https://github.com/hello-yunshu/yun-openwrt-packages/blob/main/docs/INSTALL.md) for your OpenWrt release and device architecture, then install `luci-app-performance-manager-all`.

```sh
# OpenWrt 24.10.8
opkg install luci-app-performance-manager-all

# OpenWrt 25.12.6
apk add luci-app-performance-manager-all
```

You can also download the IPK or APK for your release and architecture from [GitHub Releases](https://github.com/hello-yunshu/luci-app-performance-manager/releases). Both methods use the configured feed to resolve `rill-runtime` and `rill-runtime-manager`. The PM package includes Core, LuCI, Rill integration and the loopback endpoint. Other plugins can use the same Runtime from the feed.

<!-- release-download:start -->
- [Release page](https://github.com/hello-yunshu/luci-app-performance-manager/releases/tag/v1.1.3)
- IPK: [performance-manager-all-v1.1.3-openwrt-24.10.8-aarch64_cortex-a53.ipk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-24.10.8-aarch64_cortex-a53.ipk)
- IPK: [performance-manager-all-v1.1.3-openwrt-24.10.8-aarch64_cortex-a72.ipk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-24.10.8-aarch64_cortex-a72.ipk)
- IPK: [performance-manager-all-v1.1.3-openwrt-24.10.8-aarch64_cortex-a76.ipk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-24.10.8-aarch64_cortex-a76.ipk)
- IPK: [performance-manager-all-v1.1.3-openwrt-24.10.8-aarch64_generic.ipk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-24.10.8-aarch64_generic.ipk)
- IPK: [performance-manager-all-v1.1.3-openwrt-24.10.8-arm_cortex-a7_neon-vfpv4.ipk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-24.10.8-arm_cortex-a7_neon-vfpv4.ipk)
- IPK: [performance-manager-all-v1.1.3-openwrt-24.10.8-x86_64.ipk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-24.10.8-x86_64.ipk)
- APK: [performance-manager-all-v1.1.3-openwrt-25.12.6-aarch64_cortex-a53.apk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-25.12.6-aarch64_cortex-a53.apk)
- APK: [performance-manager-all-v1.1.3-openwrt-25.12.6-aarch64_cortex-a72.apk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-25.12.6-aarch64_cortex-a72.apk)
- APK: [performance-manager-all-v1.1.3-openwrt-25.12.6-aarch64_cortex-a76.apk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-25.12.6-aarch64_cortex-a76.apk)
- APK: [performance-manager-all-v1.1.3-openwrt-25.12.6-aarch64_generic.apk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-25.12.6-aarch64_generic.apk)
- APK: [performance-manager-all-v1.1.3-openwrt-25.12.6-arm_cortex-a7_neon-vfpv4.apk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-25.12.6-arm_cortex-a7_neon-vfpv4.apk)
- APK: [performance-manager-all-v1.1.3-openwrt-25.12.6-x86_64.apk](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/performance-manager-all-v1.1.3-openwrt-25.12.6-x86_64.apk)
- Checksums: [SHA256SUMS.txt](https://github.com/hello-yunshu/luci-app-performance-manager/releases/download/v1.1.3/SHA256SUMS.txt)
<!-- release-download:end -->

If you already have the package with this name, upgrade it through the feed.

### Migrating from legacy split packages or Preview

If you have legacy split packages (`performance-manager`, `luci-app-performance-manager`, `performance-manager-rill`, `performance-manager-loopback-endpoint`, or `luci-i18n-performance-manager-zh-cn`), back up `/etc/config/performance-manager` and `/etc/performance-manager/`. During a maintenance window, remove the installed legacy PM packages and install the unified package.

If you have `rill-runtime-preview`, first confirm that other plugins have migrated to Stable Runtime. During a maintenance window, back up PM configuration and data, remove the old PM packages and Preview, then install the unified package. If the package manager reports remaining dependencies, migrate those plugins first. The shared Stable package `rill-runtime` can stay installed.

### Package info

| Item | Value |
|---|---|
| Recommended package | `luci-app-performance-manager-all` (one PM package) |
| Target | OpenWrt 24.10.8 IPK / 25.12.7 APK; verify each target against CI and release assets |
| Current source candidate | `1.1.8` |
| PM package version (current source build candidate) | `1.1.8-r1` |
| Service script | `/etc/init.d/performance-manager` |
| UCI config | `/etc/config/performance-manager` |
| Core binary | `/usr/sbin/performance-manager.uc` |
| RPC backend | `performance-manager` (`ubus call performance-manager <method>`) |

### Dependencies

```text
ucode ucode-mod-fs ucode-mod-ubus ucode-mod-uci ucode-mod-rtnl ucode-mod-uloop ucode-mod-log ucode-mod-socket uci ubus coreutils-timeout rpcd luci-base luci-i18n-base-zh-cn
```

The unified package resolves the Core and LuCI runtime dependencies above, and additionally depends on the shared `rill-runtime-manager` and `rill-runtime`. Tools in the `recommended` performance profile, such as `ethtool`, `ip-full`, `tc-tiny`, `ss`, and `nstat`, are optional diagnostics and do not prevent the PM core from starting; the profile reports them as missing when they are absent. Equivalent variant packages (such as `tc-tiny`/`tc-full`, `ip-full`/`ip-tiny`, `tcpdump-mini`/`tcpdump`, `iw-full`/`iw`, and `mtr-json`/`mtr-nojson`) satisfy a requirement through the profile's `packageAlternatives`, avoiding false missing-package reports when a distribution selects a conflicting variant.

## Usage

### LuCI UI (Services → Performance Manager)

The UI is Simplified-Chinese-first and automatically follows the OpenWrt/LuCI system language setting: choose Chinese in LuCI "System → Language and Style" for Chinese, or English for English (English is the secondary language and the fallback for unmatched locales).

| Page | Description |
|---|---|
| Overview | System health, background tasks and authorization status |
| Settings | Components, updates and service configuration |
| Authorization and endpoints | Manage permissions and pair LAN or WAN endpoints |
| Smart optimization | Review plans and switch between policy, performance tests, capabilities, Rill decisions and diagnostics in Expert tools |
| History and rollback | Review transactions and roll back changes |

### Runtime API

```sh
ubus call performance-manager status '{}'
ubus call performance-manager capabilities '{}'
ubus call performance-manager topology '{}'
ubus call performance-manager targets '{}'
ubus call performance-manager paths '{}'
ubus call performance-manager analyze '{}'
ubus call performance-manager recommendations '{}'
ubus call performance-manager transactions '{}'
ubus call performance-manager locks '{}'
ubus call performance-manager history '{"limit":100}'
ubus call performance-manager diagnostics '{}'
ubus call performance-manager rill_status '{}'
```

A currently legal safe action is applied only by Action ID + resolved TargetRef:

```sh
ubus call performance-manager apply '{"actionId":"nic.ring.floor","target":"<stableId>"}'
ubus call performance-manager confirm '{"transactionId":"<tx>"}'
ubus call performance-manager rollback '{"transactionId":"<tx>"}'
```

Benchmark lifecycle:

```sh
ubus call performance-manager benchmark_start '{"actionId":"<actionId>","measurementClass":"controlled_ab"}'
ubus call performance-manager benchmark_status '{"sessionId":"<session>"}'
ubus call performance-manager benchmark_stop '{"sessionId":"<session>"}'
```

## Project structure

```text
package/performance-manager/files/
├── etc/
│   ├── config/performance-manager    # UCI config
│   ├── init.d/performance-manager    # procd service script
│   └── uci-defaults/90-performance-manager
├── lib/upgrade/keep.d/performance-manager
└── usr/
    ├── sbin/performance-manager.uc   # Core (ucode/ubus)
    └── share/performance-manager/
        ├── contracts.uc              # safe action contracts
        ├── profiles/                 # capability profiles
        └── schemas/                  # JSON schemas (validation)

package/luci-app-performance-manager/
├── htdocs/luci-static/resources/performance-manager/   # api.js / ui.js
├── htdocs/luci-static/resources/view/performance-manager/  # 8 views
├── po/zh_Hans/                        # Simplified Chinese translation
└── root/usr/share/luci/menu.d/        # LuCI menu registration

package/luci-app-performance-manager-all/Makefile  # merges PM-owned content and compiled zh-cn LMO into one target package
```

## Architecture

```text
┌──────────────┐ ubus/rpcd ┌────────────────────────┐
│   LuCI UI    │ ─────────→ │  performance-manager   │
│  (8 views)   │ ←───────── │  Core (ucode/ubus)     │
└──────────────┘  JSON     └───────────┬────────────┘
                                      │ stdin/stdout subprocess (bounded, v3)
                          ┌───────────▼────────────┐
                          │ Rill integration layer   │
                          │ (inside PM package only) │
                          └───────────┬────────────┘
                                      │ generic Runtime v3
                          ┌───────────▼────────────┐
                          │ shared Runtime package   │
                          │ ranking, no actuator      │
                          └────────────────────────┘
```

> **Consumer ownership boundary.** Rill Runtime source and the canonical package remain owned by `hello-yunshu/rill-openwrt-packages`; the unified PM package depends on it and does not own `/usr/bin/rill-runtime`. Runtime only ranks/reports and cannot apply router changes. Core remains fail-closed when Runtime is missing or incompatible.

## MacBook + Docker local Portable validation

Run the repeatable repository-software validation before pushing:

```sh
make portable-macos
# or: tools/docker-validate/run-local-macos.sh
```

Prerequisites are Docker Desktop, Git, Python 3, an authenticated `gh` CLI, and network access to GitHub / OpenWrt. The same-SHA CI and same-SHA Build for the current commit must already have completed successfully. The first run automatically downloads and verifies the OpenWrt 25.12.6 x86_64 rootfs; later runs may reuse the rootfs cache, but always re-check it against the official `sha256sums`. If the same-SHA Build is not complete, the result is `BLOCKED`, not a project-code `FAIL`.

The entry point reuses the existing source audit, OpenWrt ucode harness, artifact identity, package-composition gate, and portable gate. Run evidence is written to untracked `local-evidence/` and bound to the current commit SHA; package artifacts must come from a same-SHA GitHub Actions Build, never from `latest` or an older branch cache.

`Mac Docker PASS != Hardware PASS`. As of 2026-11-22 the repository owner removed the hardware-evidence precondition for Stable: a `portable-docker` profile whose gates all PASS may authorize a Stable release. Portable evidence still records `hardwareCoverage = NOT_EVALUATED`, and release notes disclose that real NIC behavior, Hyper-V/KVM, LAN-WAN, sysupgrade, reboot, and a real-router 12-hour soak were not executed. If Docker Desktop, linux/amd64 emulation, network downloads, or same-SHA artifacts are unavailable, the entry point reports a diagnostic `BLOCKED` instead of fabricating PASS.

**Data flow**:

1. Core discovers capabilities and topology through ubus / rtnl / uci and keeps stable TargetRefs
2. The UI queries status / capabilities / recommendations via `ubus call performance-manager <method>`
3. Legal actions run through the transaction engine: read-back → health verification → commit-confirm → rollback when needed
4. Validated outcomes optionally feed Rill; Rill only returns advisory output; Core stays healthy and fails closed when Rill is missing / protocol-incompatible

## UCI configuration reference

### core section (main)

| Option | Type | Default | Description |
|---|---|---|---|
| `enabled` | boolean | 1 | Enable Core |
| `automation` | enum | smart_approval | automation level |
| `assisted_auto` | boolean | 0 | legacy Assisted Auto migration preference; not a versioned grant and never starts autonomous changes by itself |
| `maintenance_start` / `maintenance_end` | string | 03:00 / 05:00 | maintenance window for unattended automatic changes; an explicit 30-minute temporary authorization is not restricted by it |
| `goal` | enum | balanced | optimization goal |
| `profile` | string | recommended | capability profile |
| `telemetry` / `history` | boolean | 1 | collection and persistent history toggles |
| `telemetry_interval` / `deep_interval` | integer | 45 / 600 | sampling interval (seconds) |
| `commit_confirm_seconds` | integer | 30 | commit-confirm window |
| `state_dir` | string | /tmp/performance-manager | runtime state (tmpfs) |
| `persistent_dir` | string | /etc/performance-manager | persistent directory |
| `health_dns_name` | string | openwrt.org | health-check DNS target |
| `oom_window_seconds` / `max_load_per_cpu` / `max_cpu_steal_percent` / `max_thermal_millicelsius` | integer | 600 / 2 / 20 / 90000 | health gate thresholds |

### rill section (Runtime v3)

| Option | Type | Default | Description |
|---|---|---|---|
| `enabled` | boolean | 1 | enable external Runtime |
| `binary` | string | (empty) | external Runtime path; empty uses `/usr/bin/rill-runtime` |
| `max_message` | integer | 65536 | max message bytes |
| `timeout_ms` | integer | 1000 | call timeout |
| `state_file` | string | /etc/performance-manager/rill/runtime-state.json | Rill persistent state file |

`mode` is not a UCI option: Runtime is fixed to advisory-only behavior and has no apply authority. The legacy `shadow` section is read once by upgrade migration.

### benchmark section

| Option | Type | Default | Description |
|---|---|---|---|
| `require_explicit_start` | boolean | 1 | benchmark must be started explicitly |
| `one_variable` | boolean | 1 | one-variable controlled A/B |
| `allow_background_saturation` | boolean | 0 | background WAN saturation not allowed |
| `default_measurement_class` | enum | passive_before_after | default measurement class |
| `candidate_timeout_seconds` | integer | 120 | candidate timeout |
| `session_idle_seconds` | integer | 600 | session idle timeout |

## Build and audit

This project is built and verified automatically with GitHub Actions, triggered by pushing to main or manually:

**`ci.yml` (source, behavior, contract & Runtime v3 verification)**
- **static**: unit tests + contract validation + source gates + final audit + LuCI JS syntax & render smoke
- **rill-runtime-v3**: verifies the generic Runtime v3 handshake/health/decide/feedback contract and fail-closed behavior
- **openwrt-ucode**: compiles and validates Core ucode inside the official OpenWrt 25.12.6 rootfs

**`build-openwrt.yml` (remote official SDK build)**
- **openwrt-sdk-build**: builds the single unified PM package for OpenWrt 24.10.8/IPK and 25.12.6/APK across six architectures; Core, LuCI, Rill integration and the loopback endpoint are all inside that package, with no legacy split packages built.

Public release staging emits only the 12 target-specific unified PM IPK/APK packages and `SHA256SUMS.txt`; JSON, MD, ZIP and standalone Runtime artifacts remain private Actions artifacts.

> The generic Runtime binary is intentionally external and is installed or updated through the shared Runtime manager.

### Building from source with the OpenWrt SDK

Configure the Rill source feed that provides `rill-runtime` and `rill-runtime-manager` in the SDK first. Build the unified package using the commands below.

```sh
cd /path/to/openwrt-sdk
./scripts/feeds update -a
./scripts/feeds install -a
mkdir -p package/openwrt-performance-manager
cp -a /path/to/luci-app-performance-manager/package/* package/openwrt-performance-manager/
cp /path/to/luci-app-performance-manager/VERSION package/openwrt-performance-manager/
make defconfig
make package/luci-app-performance-manager-all/compile V=s
```

For Core-only verification, use `make package/performance-manager/compile V=s`.

Local quick verification:

```sh
make audit          # unit tests + contract validation + source gates + final audit
make package        # build release artifacts
```

- On-target gate: `scripts/openwrt-target-gate.sh`
- Resource / write soak: `scripts/openwrt-resource-soak.sh`

> Historical public `1.0.3` uses the explicit `portable-docker` release profile and does not claim Hyper-V, real-router A/B, firmware sysupgrade, or 24-hour soak coverage; claiming that coverage still requires separate `hardware`-profile evidence. Since 2026-11-22, a `portable-docker` profile with all gates PASS may authorize Stable for `v1.0.7+`, provided it discloses `hardwareCoverage=NOT_EVALUATED` and does not claim hardware PASS. Only the `hardware` profile may report hardware PASS. The current `hardware`-profile soak threshold is 12h+, not 24h; Runtime qualification remains a separate release gate, and the external `rill-runtime` package is qualified and published by its own feed.

## Documentation

- `docs/ARCHITECTURE.md` · `docs/RELEASE_CHECKLIST.md`

## License

This project is licensed under **GNU GPL v3.0-only** ([LICENSE](LICENSE)). As free software you may use, modify and redistribute it, but any modified version must also be released under GPL-3.0 with the corresponding source code.
