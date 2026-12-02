from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
import gzip
import json
import os
from setuptools import find_packages, setup
from setuptools.command.bdist_egg import bdist_egg
from setuptools.command.build_py import build_py


ROOT = Path(__file__).parent
os.chdir(ROOT)
VERSION = json.loads((ROOT.parent / 'package.json').read_text())['version']


class BuildResources(build_py):
    def run(self):
        super().run()
        resources = Path(self.build_lib) / 'deluge_deck' / 'data' / 'resources'
        for file in resources.rglob('*'):
            if file.suffix not in {'.json', '.css', '.svg', '.js'} or file.stat().st_size < 1024:
                continue
            source = file.read_bytes()
            payload = gzip.compress(source, compresslevel=6, mtime=0)
            if len(payload) < len(source):
                file.with_suffix(file.suffix + '.gz').write_bytes(payload)


class ReleaseEgg(bdist_egg):
    def run(self):
        super().run()
        if self.dry_run:
            return
        # Setuptools records local file timestamps and permissions. Strip
        # those differences so the tagged egg and CI download can be compared.
        egg = Path(self.egg_output)
        normalized = egg.with_suffix('.tmp')
        try:
            with ZipFile(egg) as source, ZipFile(normalized, 'w') as dest:
                for name in sorted(source.namelist()):
                    entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
                    entry.create_system = 3
                    entry.external_attr = 0o100644 << 16
                    dest.writestr(entry, source.read(name), compress_type=ZIP_DEFLATED, compresslevel=6)
            normalized.replace(egg)
        finally:
            normalized.unlink(missing_ok=True)


setup(
    # Keep this name unhyphenated: Deluge uses the project name as the
    # component namespace shared by the core, GTK, and WebUI managers.
    name='DelugeDeck',
    version=VERSION,
    description='Modern Deluge WebUI with drag-and-drop torrent intake',
    author='Deluge Deck contributors',
    url='https://github.com/micro23/deluge-deck',
    license='GPL-3.0-or-later',
    packages=find_packages(),
    cmdclass={'build_py': BuildResources, 'bdist_egg': ReleaseEgg},
    package_data={'deluge_deck': ['data/*.js', 'data/*.css', 'data/*.txt', 'data/resources/*.json', 'data/resources/*.css', 'data/resources/themes/*.json', 'data/resources/assets/*']},
    include_package_data=True,
    entry_points={
        # Entry-point names must match the egg project name Deluge reports.
        'deluge.plugin.core': ['DelugeDeck = deluge_deck:CorePlugin'],
        'deluge.plugin.gtk3ui': ['DelugeDeck = deluge_deck:Gtk3UIPlugin'],
        'deluge.plugin.gtkui': ['DelugeDeck = deluge_deck:GtkUIPlugin'],
        'deluge.plugin.webui': ['DelugeDeck = deluge_deck:WebUIPlugin'],
        # Older Deluge builds called the WebUI entry-point group ``web``.
        'deluge.plugin.web': ['DelugeDeck = deluge_deck:WebUIPlugin'],
    },
    zip_safe=False,
)
