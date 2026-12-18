PKG_MAKEFILE_DIR:=$(dir $(abspath $(lastword $(MAKEFILE_LIST))))
include $(TOPDIR)/rules.mk

PKG_NAME:=performance-manager-loopback-endpoint
include $(PKG_MAKEFILE_DIR)package-version.mk
PKG_RELEASE:=17
PKG_LICENSE:=GPL-3.0-only
PKG_MAINTAINER:=OpenWrt Performance Manager contributors

include $(INCLUDE_DIR)/package.mk

define Package/performance-manager-loopback-endpoint
  SECTION:=net
  CATEGORY:=Network
  SUBMENU:=Routing and Redirection
  TITLE:=Optional local-only autonomous benchmark endpoint
  DEPENDS:=+performance-manager-core +python3-light +python3-ctypes +python3-logging +python3-urllib +iperf3 +iputils-ping
  PKGARCH:=all
endef

define Package/performance-manager-loopback-endpoint/description
  Optional one-shot local loopback measurement worker. It runs only for an
  authorized Core benchmark session, binds to 127.0.0.1 and submits evidence
  to the Core transaction path. It does not measure forwarding or WAN paths.
endef

define Package/performance-manager-loopback-endpoint/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
# Removal and upgrade both stop only autonomous local sessions through Core;
# Core owns rollback and retains the benchmark lock until the one-shot worker
# exits and its uloop callback acknowledges termination.
out=$$(ubus call performance-manager benchmark_endpoint_cleanup '{}' 2>/dev/null) || {
	echo "performance-manager-loopback-endpoint: Core cleanup request failed" >&2
	exit 1
}
printf '%s' "$$out" | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' || {
	echo "performance-manager-loopback-endpoint: Core refused session cleanup" >&2
	exit 1
}
attempt=0
while [ "$$attempt" -lt 30 ]; do
	out=$$(ubus call performance-manager benchmark_endpoint_workers '{}' 2>/dev/null) || {
		echo "performance-manager-loopback-endpoint: Core worker status unavailable" >&2
		exit 1
	}
	if printf '%s' "$$out" | tr -d ' \011\012\015' | grep -Fq '"workers":[]'; then
		out=$$(ubus call performance-manager benchmark_endpoint_cleanup '{}' 2>/dev/null) || exit 1
		printf '%s' "$$out" | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' || exit 1
		exit 0
	fi
	attempt=$$((attempt + 1))
	sleep 1
done
echo "performance-manager-loopback-endpoint: worker did not acknowledge stop within 30 seconds; package removal aborted" >&2
exit 1
endef

define Build/Compile
	:
endef

define Package/performance-manager-loopback-endpoint/install
	$(INSTALL_DIR) $(1)/usr/sbin $(1)/usr/libexec/performance-manager-loopback
	$(INSTALL_BIN) ./files/usr/sbin/performance-manager-loopback-endpoint $(1)/usr/sbin/performance-manager-loopback-endpoint
	$(INSTALL_BIN) ./files/usr/libexec/performance-manager-loopback/pm_companion_agent.py $(1)/usr/libexec/performance-manager-loopback/pm_companion_agent.py
endef

$(eval $(call BuildPackage,performance-manager-loopback-endpoint))
