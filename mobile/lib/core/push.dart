import 'dart:async';
import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:material_ui/material_ui.dart';

import 'api.dart';

/// Push notifications through Firebase Cloud Messaging.
///
/// Everything that creates an in-app notification on the website (task
/// assigned, query raised, material request, inspection issue, reminders…)
/// is also pushed to the user's phones by the server. This class:
///  * registers the device token with the server after sign-in;
///  * shows a banner when a push arrives while the app is open;
///  * opens the related screen when the user taps a push (app in background
///    or closed);
///  * tells listening screens (Home badge, lists) to refresh.
///
/// Requires Firebase to be configured for the app (google-services.json /
/// GoogleService-Info.plist); without it this quietly does nothing and the
/// in-app notification list still works.
class Push {
  static bool _initialised = false;
  static String? _token;
  static StreamSubscription<String>? _tokenSub;
  static StreamSubscription<RemoteMessage>? _msgSub;
  static StreamSubscription<RemoteMessage>? _openSub;

  /// Set on MaterialApp so pushes can open screens and show banners.
  static final navigatorKey = GlobalKey<NavigatorState>();
  static final messengerKey = GlobalKey<ScaffoldMessengerState>();

  /// Bumped on every push; screens listen to refresh counts and lists.
  static final events = ValueNotifier<int>(0);

  /// Maps a notification's data ({entityType, entityId}) to a screen.
  /// Set by the app (see main.dart) to avoid an import cycle with screens.
  static Widget? Function(Map<String, dynamic> data)? resolveTarget;

  static Future<void> register() async {
    try {
      if (!_initialised) {
        await Firebase.initializeApp();
        _initialised = true;
      }
      final fm = FirebaseMessaging.instance;
      await fm.requestPermission();
      // iOS: show the system banner even while the app is open.
      await fm.setForegroundNotificationPresentationOptions(alert: true, badge: true, sound: true);

      // onRegistered fires with the token now and again whenever it rotates.
      _tokenSub ??= fm.onRegistered.listen((t) {
        _token = t;
        Api.I.post('/notifications/devices', {'token': t, 'platform': Platform.isIOS ? 'ios' : 'android'}).catchError((_) => null);
      });
      await fm.register();

      _msgSub ??= FirebaseMessaging.onMessage.listen(_onForeground);
      _openSub ??= FirebaseMessaging.onMessageOpenedApp.listen((m) => _open(m.data));
      // App was closed and opened by tapping a notification.
      final initial = await fm.getInitialMessage();
      if (initial != null) _open(initial.data);
    } catch (e) {
      debugPrint('Push not available: $e');
    }
  }

  static void _onForeground(RemoteMessage m) {
    events.value++;
    if (Platform.isIOS) return; // iOS shows the system banner itself.
    final title = m.notification?.title ?? '${m.data['title'] ?? 'New notification'}';
    final body = m.notification?.body ?? '';
    final target = resolveTarget?.call(m.data);
    messengerKey.currentState
      ?..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(
        behavior: SnackBarBehavior.floating,
        duration: const Duration(seconds: 6),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
          if (body.isNotEmpty) Text(body, maxLines: 2, overflow: TextOverflow.ellipsis),
        ]),
        action: target == null ? null : SnackBarAction(label: 'Open', onPressed: () => _push(target)),
      ));
  }

  static void _open(Map<String, dynamic> data) {
    events.value++;
    final target = resolveTarget?.call(data);
    if (target == null) return;
    // Let the home screen build first when the app is starting.
    WidgetsBinding.instance.addPostFrameCallback((_) => _push(target));
  }

  static void _push(Widget screen) {
    navigatorKey.currentState?.push(MaterialPageRoute(builder: (_) => screen));
  }

  static Future<void> unregister() async {
    if (_token == null) return;
    try {
      await Api.I.delete('/notifications/devices', {'token': _token});
    } catch (_) {}
  }
}
