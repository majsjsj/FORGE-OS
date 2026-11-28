from forge_os.engines.quality import inspect_project_quality

def make_flutter_project(root):
    (root / "README.md").write_text("# App", encoding="utf-8")
    (root / ".gitignore").write_text(".dart_tool/\n.env\n", encoding="utf-8")
    (root / "LICENSE").write_text("License", encoding="utf-8")
    (root / "pubspec.yaml").write_text("name: demo\n", encoding="utf-8")
    (root / "lib").mkdir()
    (root / "lib/main.dart").write_text("void main() {}", encoding="utf-8")
    (root / "test").mkdir()
    (root / "test/widget_test.dart").write_text("void main() {}", encoding="utf-8")

def test_flutter_static_quality_report(tmp_path):
    make_flutter_project(tmp_path)
    report = inspect_project_quality(str(tmp_path))
    assert report["engine"] == "flutter"
    assert report["passed"] is True
    assert report["verification_boundary"]["engine_import"] == "not_run"

def test_secret_file_fails_static_quality(tmp_path):
    make_flutter_project(tmp_path)
    (tmp_path / ".env").write_text("TOKEN=secret-value-123456", encoding="utf-8")
    report = inspect_project_quality(str(tmp_path))
    assert report["passed"] is False
    assert any(f["code"] == "secret_hygiene" for f in report["findings"])

def test_missing_project_is_rejected(tmp_path):
    try:
        inspect_project_quality(str(tmp_path / "missing"))
    except NotADirectoryError:
        pass
    else:
        raise AssertionError("Expected missing project path to be rejected.")
