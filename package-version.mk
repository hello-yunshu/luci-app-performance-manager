# Shared OpenWrt package version resolver. Each package keeps a VERSION file
# (or a relative symlink to the repository's canonical VERSION) beside this
# include, so feed installs and SDK staging use the same lookup rule.
PKG_VERSION_FILE:=$(dir $(abspath $(lastword $(MAKEFILE_LIST))))VERSION
ifeq ($(wildcard $(PKG_VERSION_FILE)),)
  $(error Missing VERSION beside $(lastword $(MAKEFILE_LIST)))
endif
PKG_VERSION_VALID:=$(shell awk 'NR == 1 { version = $$0 } END { if (NR != 1 || version !~ /^[0-9]+\.[0-9]+\.[0-9]+(-rc\.[0-9]+)?$$/) exit 1; print "yes" }' "$(PKG_VERSION_FILE)")
ifneq ($(PKG_VERSION_VALID),yes)
  $(error Invalid VERSION beside $(lastword $(MAKEFILE_LIST)); expected one line matching MAJOR.MINOR.PATCH[-rc.N])
endif
PKG_VERSION:=$(shell sed -E 's/-rc\./_rc/' "$(PKG_VERSION_FILE)")
