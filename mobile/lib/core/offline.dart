import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';

/// Offline support for sites with weak or no signal.
///
///  * Reads: every successful GET is kept on the phone; when the server
///    cannot be reached the last copy is shown instead (see [Api]).
///  * Writes: attendance, check-ins, photos, inspections, material requests,
///    queries… made without a connection are saved in an outbox and sent in
///    order when the phone is back online ([sync]).
class Offline extends ChangeNotifier {
  Offline._();
  static final Offline I = Offline._();

  Directory? _dir;
  List<Map<String, dynamic>> _queue = [];
  final List<Map<String, dynamic>> failed = []; // rejected by the server when replayed
  bool syncing = false;
  bool showingCache = false; // last read came from the phone, not the server
  DateTime? lastSync;
  Timer? _timer;

  /// Sends one queued request; set by [Api] (avoids an import cycle).
  Future<void> Function(Map<String, dynamic> item)? sender;

  int get pending => _queue.length;
  List<Map<String, dynamic>> get queue => List.unmodifiable(_queue);

  Future<Directory> _root() async {
    if (_dir != null) return _dir!;
    final base = await getApplicationSupportDirectory();
    _dir = Directory('${base.path}/offline');
    await Directory('${_dir!.path}/cache').create(recursive: true);
    return _dir!;
  }

  Future<File> get _queueFile async => File('${(await _root()).path}/outbox.json');

  Future<void> load() async {
    try {
      final f = await _queueFile;
      if (await f.exists()) _queue = (jsonDecode(await f.readAsString()) as List).cast<Map<String, dynamic>>();
    } catch (_) {
      _queue = [];
    }
    _timer ??= Timer.periodic(const Duration(seconds: 45), (_) {
      if (_queue.isNotEmpty) sync();
    });
    notifyListeners();
    if (_queue.isNotEmpty) unawaited(sync());
  }

  Future<void> _save() async {
    try {
      await (await _queueFile).writeAsString(jsonEncode(_queue));
    } catch (_) {}
  }

  /// Adds a request to the outbox.
  Future<void> enqueue(String method, String path, Object? body) async {
    _queue.add({
      'id': DateTime.now().microsecondsSinceEpoch,
      'method': method,
      'path': path,
      'body': body,
      'label': describe(method, path),
      'at': DateTime.now().toIso8601String(),
    });
    await _save();
    notifyListeners();
  }

  /// Replays the outbox in order. Stops at the first network error; requests
  /// the server rejects are moved to [failed] so they do not block the rest.
  Future<void> sync() async {
    if (syncing || _queue.isEmpty || sender == null) return;
    syncing = true;
    notifyListeners();
    try {
      while (_queue.isNotEmpty) {
        final item = _queue.first;
        try {
          await sender!(item);
        } on OfflineException {
          break; // still offline
        } catch (e) {
          failed.add({...item, 'error': '$e'});
        }
        _queue.removeAt(0);
        await _save();
        notifyListeners();
      }
      if (_queue.isEmpty) lastSync = DateTime.now();
    } finally {
      syncing = false;
      notifyListeners();
    }
  }

  void clearFailed() {
    failed.clear();
    notifyListeners();
  }

  /// Drops everything (sign-out or switching company).
  Future<void> reset() async {
    _queue = [];
    failed.clear();
    await _save();
    try {
      final c = Directory('${(await _root()).path}/cache');
      if (await c.exists()) await c.delete(recursive: true);
      await c.create(recursive: true);
    } catch (_) {}
    notifyListeners();
  }

  // ---- read cache ----
  static String _hash(String s) {
    // FNV-1a 64-bit, stable across app runs.
    var h = 0xcbf29ce484222325;
    for (final c in utf8.encode(s)) {
      h ^= c;
      h = (h * 0x100000001b3) & 0xFFFFFFFFFFFFFFFF;
    }
    return h.toUnsigned(64).toRadixString(16);
  }

  Future<void> remember(String key, String body) async {
    try {
      await File('${(await _root()).path}/cache/${_hash(key)}.json').writeAsString(body);
    } catch (_) {}
  }

  Future<String?> recall(String key) async {
    try {
      final f = File('${(await _root()).path}/cache/${_hash(key)}.json');
      return await f.exists() ? await f.readAsString() : null;
    } catch (_) {
      return null;
    }
  }

  void markCache(bool fromCache) {
    if (showingCache == fromCache) return;
    showingCache = fromCache;
    notifyListeners();
  }

  /// Short human label for an outbox item.
  static String describe(String method, String path) {
    if (path.startsWith('/attendance/me/check-in')) return 'Check-in';
    if (path.startsWith('/attendance/me/check-out')) return 'Check-out';
    if (path.startsWith('/attendance/day')) return 'Attendance sheet';
    if (path.startsWith('/files')) return 'Photo';
    if (path.startsWith('/inspections')) return 'Inspection update';
    if (path.startsWith('/materials/requests')) return 'Material request';
    if (path.startsWith('/materials/consume')) return 'Material used';
    if (path.startsWith('/queries')) return 'Query';
    if (path.startsWith('/finance/petty-cash')) return 'Site expense';
    if (path.startsWith('/projects') && path.contains('/tasks/')) return 'Task update';
    if (path.startsWith('/projects')) return 'Project update';
    return 'Change';
  }
}

/// Thrown when the server cannot be reached and nothing could be done
/// (reads with no saved copy). Writes are queued instead — see [SavedOffline].
class OfflineException implements Exception {
  OfflineException(this.message);
  final String message;
  @override
  String toString() => message;
}
