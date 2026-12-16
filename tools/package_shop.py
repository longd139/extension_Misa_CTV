"""Build a minimal unpacked Chrome extension without changing/deleting source data."""
from pathlib import Path
import hashlib
import json
import re
import shutil
import subprocess
import zipfile


ROOT = Path(__file__).resolve().parents[1]
RUNTIME_DIRS = ('content', 'popup', 'partial-delivery', 'lib', 'icons')
ALLOWED_SUFFIXES = {'.js', '.css', '.html', '.png', '.svg', '.woff', '.woff2'}


def package():
    subprocess.run(['node', str(ROOT / 'tools' / 'build_stocktake.js'), '--check'], check=True)
    manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8-sig'))
    version = manifest['version']
    if not re.fullmatch(r'\d+(?:\.\d+){0,3}', version):
        raise ValueError('Invalid Chrome manifest version')
    out = ROOT.parent / f'shop-release-v{version}'
    # Never delete/overwrite a release, source checkout, or user files.
    if out.exists():
        raise FileExistsError(f'Release already exists: {out}')
    sources = [ROOT / 'manifest.json', ROOT / 'service-worker.js']
    for directory in RUNTIME_DIRS:
        sources.extend(p for p in (ROOT / directory).rglob('*')
                       if p.is_file() and p.suffix.lower() in ALLOWED_SUFFIXES)
    paths = {p.relative_to(ROOT).as_posix() for p in sources}

    def check_ref(reference, parent=''):
        if not reference or reference.startswith(('data:', 'http:', 'https:', '#', '//')):
            return
        target = (ROOT / parent / reference.split('?')[0].split('#')[0]).resolve()
        rel = target.relative_to(ROOT).as_posix()
        if rel not in paths:
            raise ValueError(f'Missing runtime dependency: {parent}/{reference}')

    check_ref(manifest['background']['service_worker'])
    check_ref(manifest['action']['default_popup'])
    for icon in manifest.get('icons', {}).values():
        check_ref(icon)
    for icon in manifest['action'].get('default_icon', {}).values():
        check_ref(icon)
    for entry in manifest['content_scripts']:
        for ref in entry.get('js', []) + entry.get('css', []):
            check_ref(ref)
    for entry in manifest.get('web_accessible_resources', []):
        for ref in entry['resources']:
            check_ref(ref)

    checked_js = 0
    for src in sources:
        if src.suffix.lower() not in {'.js', '.html', '.css'}:
            continue
        body = src.read_text(encoding='utf-8-sig')
        if re.search(r'Bearer\s+[A-Za-z0-9_\-]{60,}', body):
            raise ValueError(f'Possible embedded credential: {src.relative_to(ROOT)}')
        if src.suffix == '.js':
            result = subprocess.run(['node', '--check', str(src)], capture_output=True,
                                    text=True, encoding='utf-8', errors='replace')
            if result.returncode:
                raise ValueError(f'JavaScript syntax error: {src.relative_to(ROOT)}')
            checked_js += 1
            for args in re.findall(r'importScripts\(([^)]+)\)', body):
                for ref in re.findall(r"['\"]([^'\"]+)['\"]", args):
                    check_ref(ref, src.parent.relative_to(ROOT).as_posix())
            for ref in re.findall(r"getURL\(['\"]([^'\"]+)['\"]\)", body):
                check_ref(ref)
        elif src.suffix == '.html':
            for ref in re.findall(r'(?:src|href)=[\"\x27]([^\"\x27]+)', body):
                check_ref(ref, src.parent.relative_to(ROOT).as_posix())
        elif src.suffix == '.css':
            for ref in re.findall(r'url\([\"\x27]?([^\"\x27)]+)', body):
                check_ref(ref, src.parent.relative_to(ROOT).as_posix())

    install = out / 'toolCalcCTV'
    install.mkdir(parents=True)
    hashes = {}
    for src in sorted(sources):
        relative = src.relative_to(ROOT)
        dest = install / relative
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest)
        hashes[relative.as_posix()] = hashlib.sha256(dest.read_bytes()).hexdigest()

    guide = f'''BẢN CÀI SHOP — PHIÊN BẢN {version}

1. Chép thư mục toolCalcCTV vào một vị trí cố định trên máy shop.
2. Chrome/Edge: chrome://extensions hoặc edge://extensions → Developer mode → Load unpacked.
3. Chọn thư mục toolCalcCTV chứa manifest.json, KHÔNG chọn file ZIP hay thư mục cha.
4. Mở/đăng nhập MISA rồi tải lại trang. Kiểm tra version {version} trên thẻ extension và Giao SG.

NẾU MÁY SHOP ĐÃ CÀI:
- Xuất sao lưu Giao SG và bảng giá CTV bằng chức năng có sẵn trước khi cập nhật.
- Giữ vị trí thư mục cài cũ, thay các file runtime bằng bản mới rồi bấm Reload extension.
- Không gỡ extension để cập nhật; sau Reload, F5 các tab MISA.
- Dữ liệu lưu trên từng browser profile; chép mã nguồn không chuyển dữ liệu máy khác.
- Nếu cần dữ liệu từ máy phát triển, xuất/nhập riêng dữ liệu Giao SG và bảng giá CTV.

KIỂM TRA NHANH:
- Mở POS, thấy giá CTV/F4, Giao SG và version mới.
- Mở bảng Giao SG, kiểm tra dữ liệu hiện có; thử thao tác đọc danh sách/chi tiết hóa đơn.
- Chưa cần tạo/hủy hóa đơn thật chỉ để thử cài đặt.

Bản cài không kèm test, prompt, tài liệu lập trình, mẫu request, Excel cá nhân hay lịch sử Git.
Giữ thư mục cài này sau khi cài; extension unpacked đọc file trực tiếp tại đây.
'''
    (out / 'HUONG-DAN-CAI-DAT.txt').write_text(guide, encoding='utf-8-sig')
    archive = out / f'toolCalcCTV-v{version}.zip'
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as z:
        for file in sorted(install.rglob('*')):
            if file.is_file():
                z.write(file, file.relative_to(out))
        z.write(out / 'HUONG-DAN-CAI-DAT.txt', 'HUONG-DAN-CAI-DAT.txt')
    with zipfile.ZipFile(archive) as z:
        if z.testzip() is not None:
            raise ValueError('ZIP integrity check failed')
        for name, digest in hashes.items():
            if hashlib.sha256(z.read('toolCalcCTV/' + name)).hexdigest() != digest:
                raise ValueError('ZIP content mismatch')
    report = {'version': version, 'runtime_files': len(hashes),
              'javascript_syntax_checks': checked_js, 'dependencies_checked': True,
              'zip_integrity': 'passed', 'sha256_files': hashes,
              'zip_sha256': hashlib.sha256(archive.read_bytes()).hexdigest(),
              'tests': 'This builder runs syntax/dependency/ZIP checks, not the application test suites. '
                       'See the separate release audit for application test results.',
              'live_pos_tested': False}
    (out / 'KIEM-TRA.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    (out / 'SHA256SUMS.txt').write_text('\n'.join(f'{v}  toolCalcCTV/{k}' for k, v in sorted(hashes.items()))
                                       + f'\n{report["zip_sha256"]}  {archive.name}\n', encoding='utf-8')
    print(json.dumps({'release': str(out), 'zip': str(archive), 'runtime_files': len(hashes),
                      'syntax_checks': checked_js, 'version': version}, ensure_ascii=True))


if __name__ == '__main__':
    package()
