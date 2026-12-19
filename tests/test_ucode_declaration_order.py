import unittest

from scripts.ucode_declaration_order import find_forward_function_calls


class UcodeDeclarationOrderTests(unittest.TestCase):
    def test_later_named_function_call_is_rejected(self):
        source = """
function caller() {
    return later_helper('x');
}
function later_helper(value) { return value; }
"""
        rows = find_forward_function_calls(source)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['caller'], 'caller')
        self.assertEqual(rows[0]['callee'], 'later_helper')
        self.assertEqual(rows[0]['callLine'], 3)

    def test_prior_forward_binding_and_local_shadow_are_allowed(self):
        source = """
let bound_helper = null;
function caller(value) {
    let local = function() { return 1; };
    bound_helper();
    local();
    value();
    return later_ok();
}
bound_helper = function() { return 2; };
function later_ok() { return 3; }
"""
        # later_ok is intentionally still a violation; only the explicit
        # top-level hook, local variable and parameter are valid exemptions.
        rows = find_forward_function_calls(source)
        self.assertEqual([row['callee'] for row in rows], ['later_ok'])

    def test_current_shipped_core_has_no_later_function_binding_calls(self):
        from pathlib import Path
        core = (Path(__file__).resolve().parents[1] /
                'package/performance-manager/files/usr/sbin/performance-manager.uc')
        self.assertEqual(find_forward_function_calls(core.read_text()), [])


if __name__ == '__main__':
    unittest.main()
