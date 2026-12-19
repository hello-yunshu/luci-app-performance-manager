import importlib.util
import re
import shutil
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "check_release_consistency", ROOT / "scripts/check_release_consistency.py")
CHECK = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CHECK)


class ReleaseConsistencyTests(unittest.TestCase):
    def test_current_repository_is_consistent(self):
        self.assertEqual(CHECK.audit(ROOT), [])

    def test_source_gates_invokes_this_checker(self):
        source_gates = (ROOT / "scripts/source_gates.py").read_text()
        self.assertIn("scripts/check_release_consistency.py", source_gates)
        self.assertIn("phases['15']", source_gates)

    def fixture(self):
        temp = tempfile.TemporaryDirectory()
        repo = Path(temp.name)
        paths = [
            "VERSION", "README.md", "README.en.md", "CHANGELOG.md",
            "docs/RELEASE_CHECKLIST.md",
            "package/performance-manager/Makefile",
            "package/performance-manager-rill/Makefile",
            "package/performance-manager-loopback-endpoint/Makefile",
            "package/luci-app-performance-manager/Makefile",
            "package/luci-app-performance-manager-all/Makefile",
            "package/performance-manager/files/usr/sbin/performance-manager.uc",
            "package/performance-manager/files/usr/share/performance-manager/contracts.uc",
            "package/luci-app-performance-manager/htdocs/luci-static/resources/performance-manager/ui.js",
        ]
        paths += [f"contracts/{name}" for name in CHECK.SCHEMA_CONSTANTS.values()]
        paths += [f"package/performance-manager/files/usr/share/performance-manager/schemas/{name}"
                  for name in CHECK.SCHEMA_CONSTANTS.values()]
        paths += [
            "contracts/capability.schema.json",
            "package/performance-manager/files/usr/share/performance-manager/schemas/capability.schema.json",
        ]
        for relative in paths:
            source = ROOT / relative
            target = repo / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
        return temp, repo

    def test_rejects_release_metadata_drift(self):
        temp, repo = self.fixture()
        self.addCleanup(temp.cleanup)
        path = repo / "README.en.md"
        text = path.read_text()
        current = re.search(
            r"\| Unified PM package version \(current source build candidate\) \| `([^`]+)` \|",
            text,
        )
        self.assertIsNotNone(current)
        path.write_text(text.replace(current.group(1), "1.1.2-r30", 1))
        errors = CHECK.audit(repo)
        self.assertTrue(any("README.en.md unified PM package version" in error for error in errors), errors)

    def test_rejects_core_schema_version_drift(self):
        temp, repo = self.fixture()
        self.addCleanup(temp.cleanup)
        path = repo / "package/performance-manager/files/usr/sbin/performance-manager.uc"
        text = path.read_text()
        path.write_text(text.replace("const AUTHORIZATION_SCHEMA_VERSION = 1;",
                                     "const AUTHORIZATION_SCHEMA_VERSION = 2;", 1))
        errors = CHECK.audit(repo)
        self.assertTrue(any("AUTHORIZATION_SCHEMA_VERSION=2 differs" in error for error in errors), errors)

    def test_rejects_footer_substitution_drift(self):
        temp, repo = self.fixture()
        self.addCleanup(temp.cleanup)
        path = repo / "package/luci-app-performance-manager-all/Makefile"
        text = path.read_text().replace("$(PKG_VERSION)-r$(PKG_RELEASE)", "$(PKG_VERSION)", 1)
        path.write_text(text)
        errors = CHECK.audit(repo)
        self.assertTrue(any("postinst does not substitute" in error for error in errors), errors)


if __name__ == "__main__":
    unittest.main()
