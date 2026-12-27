PKG_MAKEFILE_DIR:=$(dir $(abspath $(lastword $(MAKEFILE_LIST))))
include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-performance-manager-all
include $(PKG_MAKEFILE_DIR)package-version.mk
PKG_RELEASE:=1
PKG_LICENSE:=GPL-3.0-only
PKG_MAINTAINER:=OpenWrt Performance Manager contributors
PKG_BUILD_DEPENDS:=luci-base/host
PM_ALL_CONFLICTS:=performance-manager luci-app-performance-manager performance-manager-rill performance-manager-loopback-endpoint rill-runtime-preview luci-i18n-performance-manager-zh-cn

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-performance-manager-all
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=OpenWrt 性能管理器完整单包 / Performance Manager complete package
  PROVIDES:=performance-manager-core
  DEPENDS:=+luci-base +rpcd +luci-i18n-base-zh-cn +ubus +uci +ucode +ucode-mod-fs +ucode-mod-ubus +ucode-mod-uci +ucode-mod-rtnl +ucode-mod-uloop +ucode-mod-socket +ucode-mod-log +coreutils-timeout +openssl-util +rill-runtime-manager +python3-light +python3-ctypes +python3-logging +python3-urllib +iperf3 +iputils-ping +rill-runtime
  CONFLICTS:=$(PM_ALL_CONFLICTS)
  EXTRA_DEPENDS:=$(if $(CONFIG_USE_APK),$(foreach conflict,$(PM_ALL_CONFLICTS),!$(conflict) (>=0)$(comma)))
endef

define Package/luci-app-performance-manager-all/description
 一个完整的 PM 单包，包含 Core、LuCI、ACL/menu、简体中文、Rill glue、可选 loopback 测速端点以及升级保留规则。
 Rill Runtime 由共享的 rill-runtime 包提供；本包不包含 Runtime 二进制。
 / Complete PM package containing Core, LuCI, ACL/menu, Simplified Chinese,
 / Rill glue, the loopback measurement endpoint and upgrade keep rules.
 / The shared rill-runtime package owns /usr/bin/rill-runtime; this package
 / never bundles a Runtime binary.
endef

define Package/luci-app-performance-manager-all/conffiles
/etc/config/performance-manager
endef

define Package/luci-app-performance-manager-all/postinst
#!/bin/sh
sed -i 's/@PKG_FULL_VERSION@/$(PKG_VERSION)-r$(PKG_RELEASE)/g; s/@PKG_VERSION@/$(PKG_VERSION)/g' "$${IPKG_INSTROOT}/www/luci-static/resources/performance-manager/ui.js" 2>/dev/null
[ -n "$${IPKG_INSTROOT}" ] || {
	rm -f /tmp/luci-indexcache.*
	rm -rf /tmp/luci-modulecache/
	/etc/init.d/performance-manager restart >/dev/null 2>&1 || {
		echo "performance-manager: Core restart failed after package installation" >&2
		exit 1
	}
	/etc/init.d/rpcd reload 2>/dev/null
	exit 0
}
endef

define Package/luci-app-performance-manager-all/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] && exit 0
# Stop any one-shot loopback measurement worker before files are replaced or
# removed. Core owns rollback and retains the benchmark lock until the worker
# exits and its uloop callback acknowledges termination.
out=$$(ubus call performance-manager benchmark_endpoint_cleanup '{}' 2>/dev/null) || {
	echo "performance-manager: Core cleanup request failed" >&2
	exit 1
}
printf '%s' "$$out" | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' || {
	echo "performance-manager: Core refused session cleanup" >&2
	exit 1
}
attempt=0
loopback_clean=0
while [ "$$attempt" -lt 30 ]; do
	out=$$(ubus call performance-manager benchmark_endpoint_workers '{}' 2>/dev/null) || {
		echo "performance-manager: Core worker status unavailable" >&2
		exit 1
	}
	if printf '%s' "$$out" | tr -d ' \011\012\015' | grep -Fq '"workers":[]'; then
		out=$$(ubus call performance-manager benchmark_endpoint_cleanup '{}' 2>/dev/null) || exit 1
		printf '%s' "$$out" | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' || exit 1
		loopback_clean=1
		break
	fi
	attempt=$$((attempt + 1))
	sleep 1
done
if [ "$$loopback_clean" != "1" ]; then
	echo "performance-manager: loopback worker did not acknowledge stop within 30 seconds; package removal aborted" >&2
	exit 1
fi
[ "$${PKG_UPGRADE:-0}" = "1" ] && exit 0
[ -x /usr/sbin/performance-manager.uc ] || exit 0
cleanup() {
	out=$$(ubus call performance-manager cleanup '{"reason":"package-remove"}' 2>/dev/null) || return 1
	printf '%s' "$$out" | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true'
}
stop_daemon() {
	/etc/init.d/performance-manager stop >/dev/null 2>&1 || true
	/etc/init.d/performance-manager disable >/dev/null 2>&1 || true
}
# APK may stop the service before running package removal hooks. Bring the
# daemon back while its files and dependencies are still present so it can
# restore only leases it still owns before the package manager removes them.
cleanup && { stop_daemon; exit 0; }
/etc/init.d/performance-manager start >/dev/null 2>&1 || true
attempt=0
while [ "$$attempt" -lt 10 ]; do
	cleanup && { stop_daemon; exit 0; }
	attempt=$$((attempt + 1))
	sleep 1
done
echo "performance-manager: uninstall cleanup failed or daemon unreachable; start the service and retry removal" >&2
exit 1
endef

define Build/Compile
	$(INSTALL_DIR) $(PKG_BUILD_DIR)
	po2lmo $(CURDIR)/../luci-app-performance-manager/po/zh_Hans/performance-manager.po \
		$(PKG_BUILD_DIR)/performance-manager.zh-cn.lmo
endef

define Package/luci-app-performance-manager-all/install
	$(INSTALL_DIR) $(1)/etc/init.d $(1)/etc/config $(1)/etc/uci-defaults
	$(INSTALL_DIR) $(1)/usr/sbin $(1)/usr/share/performance-manager/profiles
	$(INSTALL_DIR) $(1)/usr/share/performance-manager/schemas $(1)/lib/upgrade/keep.d
	$(INSTALL_BIN) $(CURDIR)/../performance-manager/files/etc/init.d/performance-manager $(1)/etc/init.d/performance-manager
	$(INSTALL_CONF) $(CURDIR)/../performance-manager/files/etc/config/performance-manager $(1)/etc/config/performance-manager
	$(INSTALL_BIN) $(CURDIR)/../performance-manager/files/etc/uci-defaults/90-performance-manager $(1)/etc/uci-defaults/90-performance-manager
	$(INSTALL_BIN) $(CURDIR)/../performance-manager/files/usr/sbin/performance-manager.uc $(1)/usr/sbin/performance-manager.uc
	$(INSTALL_DATA) $(CURDIR)/../performance-manager/files/usr/share/performance-manager/contracts.uc $(1)/usr/share/performance-manager/contracts.uc
	$(INSTALL_DATA) $(CURDIR)/files/usr/share/performance-manager/rill-runtime-compat.json $(1)/usr/share/performance-manager/rill-runtime-compat.json
	$(CP) $(CURDIR)/../performance-manager/files/usr/share/performance-manager/profiles/* $(1)/usr/share/performance-manager/profiles/
	$(CP) $(CURDIR)/../performance-manager/files/usr/share/performance-manager/schemas/* $(1)/usr/share/performance-manager/schemas/
	$(INSTALL_DATA) $(CURDIR)/../performance-manager/files/lib/upgrade/keep.d/performance-manager $(1)/lib/upgrade/keep.d/performance-manager
	$(INSTALL_DATA) $(CURDIR)/../performance-manager-rill/files/lib/upgrade/keep.d/performance-manager-rill $(1)/lib/upgrade/keep.d/performance-manager-rill

	$(INSTALL_DIR) $(1)/usr/libexec/performance-manager-loopback
	$(INSTALL_BIN) $(CURDIR)/../performance-manager-loopback-endpoint/files/usr/sbin/performance-manager-loopback-endpoint $(1)/usr/sbin/performance-manager-loopback-endpoint
	$(INSTALL_BIN) $(CURDIR)/../performance-manager-loopback-endpoint/files/usr/libexec/performance-manager-loopback/pm_companion_agent.py $(1)/usr/libexec/performance-manager-loopback/pm_companion_agent.py

	$(INSTALL_DIR) $(1)/www $(1)/usr/share/luci $(1)/usr/share/rpcd
	$(INSTALL_DIR) $(1)/www/cgi-bin
	$(INSTALL_BIN) $(CURDIR)/../performance-manager/files/www/cgi-bin/performance-manager-endpoint $(1)/www/cgi-bin/performance-manager-endpoint
	cp -pR $(CURDIR)/../luci-app-performance-manager/htdocs/* $(1)/www/
	cp -pR $(CURDIR)/../luci-app-performance-manager/root/usr/share/luci/* $(1)/usr/share/luci/
	cp -pR $(CURDIR)/../luci-app-performance-manager/root/usr/share/rpcd/* $(1)/usr/share/rpcd/

	$(INSTALL_DIR) $(1)/usr/lib/lua/luci/i18n
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/performance-manager.zh-cn.lmo \
		$(1)/usr/lib/lua/luci/i18n/performance-manager.zh-cn.lmo
	echo "uci set luci.languages.zh_cn='简体中文 (Simplified Chinese)'; uci commit luci" \
		> $(1)/etc/uci-defaults/luci-i18n-performance-manager-zh-cn
	chmod 0755 $(1)/etc/uci-defaults/luci-i18n-performance-manager-zh-cn
endef

$(eval $(call BuildPackage,luci-app-performance-manager-all))
