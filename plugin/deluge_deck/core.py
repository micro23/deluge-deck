"""Record aggregate speed history as the existing Deluge service user."""
import logging
import time
from weakref import WeakKeyDictionary
from twisted.internet.task import LoopingCall
from deluge import component, configmanager
from deluge.core.rpcserver import export
from deluge.plugins.pluginbase import CorePluginBase
from .speed_history import SpeedHistory

log = logging.getLogger(__name__)


class Core(CorePluginBase):
    def enable(self):
        self._padding = WeakKeyDictionary()
        self._plugin_manager = component.get('CorePluginManager')
        self._plugin_manager.register_status_field('deck_padding_indices', self._padding_indices)
        self.history = SpeedHistory()
        self.history_path = configmanager.get_config_dir('deluge_deck_speed_history.json')
        try:
            self.history.load(self.history_path, int(time.time() * 1000))
        except FileNotFoundError:
            pass
        except (OSError, ValueError, TypeError, AttributeError):
            log.warning('Deluge Deck: ignoring invalid speed history')
        self.sampler = LoopingCall(self._sample)
        self.sampler.start(2, now=False)
        self.saver = LoopingCall(self._save)
        self.saver.start(300, now=False)

    def _padding_indices(self, torrent_id):
        torrent = component.get('TorrentManager')[torrent_id]
        if not torrent.has_metadata:
            return []
        if torrent not in self._padding:
            # The file flags and indexes are immutable once metadata arrives.
            # A real payload can itself be named .pad/16383.
            files = torrent.torrent_info.files()
            self._padding[torrent] = [
                index for index in range(files.num_files())
                if files.file_flags(index) & files.flag_pad_file
            ]
        return self._padding[torrent]

    def _sample(self):
        try:
            status = component.get('Core').get_session_status(['payload_download_rate', 'payload_upload_rate'])
            self.history.add(int(time.time() * 1000), status.get('payload_download_rate', 0), status.get('payload_upload_rate', 0))
        except Exception:
            log.debug('Deluge Deck: speed sample unavailable', exc_info=True)

    def _save(self):
        try:
            self.history.save(self.history_path)
        except OSError:
            log.warning('Deluge Deck: unable to save speed history')

    def disable(self):
        self._plugin_manager.deregister_status_field('deck_padding_indices')
        self._padding.clear()
        for loop in (self.sampler, self.saver):
            if loop.running:
                loop.stop()
        self._save()
        # The RPC registry holds a bound method, so its reference prevents
        # CorePluginBase.__del__ from ever unregistering this disabled plugin.
        try:
            rpc = component.get('RPCServer')
        except KeyError:
            return  # The daemon has already torn down its RPC server.
        try:
            rpc.deregister_object(self)
        except RuntimeError:
            # Deluge 2.1 and 2.2 remove our sole method while iterating the
            # registry, then raise. Only accept that completed removal.
            if any(rpc.get_object_method(name) == self.get_speed_history
                   for name in rpc.get_method_list()):
                raise

    def update(self):
        pass

    @export
    def get_speed_history(self, span=300000, points=600):
        return self.history.query(int(time.time() * 1000), span, points)
