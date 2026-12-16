"""CLI contract tests without the user's runtime, credentials or model tools."""
import importlib.util
from importlib.machinery import SourceFileLoader
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, call, patch

script = Path(__file__).resolve().parents[1] / "scripts/workplot"
loader = SourceFileLoader("workplot_cli", str(script))
cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
loader.exec_module(cli)

FLOW = "00000000-0000-4000-8000-000000000001"
PIN = dict(flowId=FLOW, version=4)


class WorkplotCliTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        data = patch.object(cli, "DATA", Path(tmp.name))
        data.start()
        self.addCleanup(data.stop)

    def test_permissions_and_symlinks(self):
        folder = cli.DATA / "agents"
        folder.mkdir()
        token = folder / (FLOW + ".token")
        token.write_text("a" * 64)
        token.chmod(0o600)
        self.assertEqual(cli.token_for(FLOW), "a" * 64)
        token.chmod(0o644)
        with self.assertRaises(cli.Problem):
            cli.token_for(FLOW)
        token.rename(folder / "other")
        token.symlink_to(folder / "other")
        with self.assertRaises(cli.Problem):
            cli.token_for(FLOW)
        with self.assertRaises(cli.Problem):
            cli.token_for("../other")

    def test_another_checkout_never_receives_authorization(self):
        (cli.DATA / "server.instance").write_text("mine")
        with patch.object(cli.http.client, "HTTPConnection") as constructor, patch.object(cli.time,"sleep"):
            conn = constructor.return_value
            health = conn.getresponse.return_value
            health.status = 200
            health.getheader.return_value = "other"
            with self.assertRaises(cli.Problem) as error:
                cli.call("secret", "find_flows")
            self.assertEqual(error.exception.data["error"], "wrong_runtime")
            conn.request.assert_called_once_with("GET", "/api/health")
            conn.close.assert_called_once()

    def test_pin_or_unique_name_and_input_check(self):
        source = cli.DATA / "notes"
        source.write_text("회의 메모: 금요일")
        row = dict(**PIN, name="회의")
        request = Mock(side_effect=[{"flows": [row]}, {"valid": True}])
        args = cli.parse(["--grant", FLOW, "prepare", "회의", "--input", str(source), "--json"])
        self.assertEqual(args.grant, FLOW)
        self.assertTrue(cli.execute(args, request)["valid"])
        self.assertEqual(request.call_args_list, [
            call("find_flows"), call("prepare_run", **PIN, source="회의 메모: 금요일")])
        self.assertEqual(cli.resolve_flow(request, FLOW+"@4"), PIN)
        with self.assertRaises(cli.Problem):
            cli.resolve_flow(lambda _: {"flows": [row, row]}, "회의")

    def test_wait_stops_for_decisions_or_quota(self):
        source = cli.DATA / "memo"
        source.write_text("memo")
        args = cli.parse(["run", FLOW+"@4", "--input", str(source), "--wait", "30", "--request-id", "stable"])
        for reason in ("document_review", "next_session_review", "question", "form", "quota"):
            gate = {"runId":"r", "reason":reason, "nextAction":"wait" if reason=="quota" else "ask_user"}
            request = Mock(side_effect=[{"runId":"r","nextAction":"get_run"},gate])
            with patch.object(cli.time,"sleep"):
                result = cli.execute(args, request)
            self.assertEqual(result["reason"], reason)
            self.assertEqual(result["requestId"], "stable")
            self.assertEqual(request.call_args_list, [
                call("start_run", **PIN, source="memo", requestId="stable"), call("get_run",runId="r")])

    def test_result_requires_explicit_file_for_multiple_documents(self):
        request = Mock(return_value={"results":["draft.md","review.md"]})
        with self.assertRaises(cli.Problem) as error:
            cli.execute(cli.parse(["result","r"]), request)
        self.assertEqual(error.exception.data["error"], "choose_result")
        request.assert_called_once_with("get_run",runId="r")

    def test_result_reassembles_split_emoji_by_server_offsets(self):
        request = Mock(side_effect=[{"results":["minutes.md"]}, {"text":"a"*7999+"\ud83d","nextOffset":8000},
                                    {"text":"\ude00끝","nextOffset":None}])
        result = cli.execute(cli.parse(["result","r"]), request)
        self.assertEqual(result["text"],"a"*7999+"😀끝")
        request.assert_called_with("get_result",runId="r",file="minutes.md",offset=8000)

    def test_invalid_requests_never_start_a_run(self):
        with self.assertRaises(cli.Problem):
            cli.parse(["run",FLOW+"@1"])
        with self.assertRaises(cli.Problem):
            cli.parse(["status","r","--wait","999"])
        path = cli.DATA / "too-long"
        path.write_text("😀"*4001)
        request = Mock()
        with self.assertRaises(cli.Problem):
            cli.execute(cli.parse(["run",FLOW+"@1","--input",str(path),"--request-id","x"]),request)
        request.assert_not_called()


if __name__ == "__main__":
    unittest.main()
