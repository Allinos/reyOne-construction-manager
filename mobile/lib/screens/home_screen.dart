import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/offline.dart';
import '../core/presence.dart';
import '../core/push.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../core/widgets.dart';
import 'attendance_screen.dart';
import 'dashboard_screen.dart';
import 'inspections_screen.dart';
import 'materials_screen.dart';
import 'notifications_screen.dart';
import 'projects_screen.dart';
import 'queries_screen.dart';
import 'site_expenses_screen.dart';
import 'tasks_screen.dart';

class _Tile {
  const _Tile(this.title, this.icon, this.color, this.builder);
  final String title;
  final IconData icon;
  final Color color;
  final WidgetBuilder builder;
}

/// Home: only the modules this company has enabled AND this user may use.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _unread = 0;
  List<dynamic> _attention = const [];
  Map<String, dynamic>? _me; // self check-in state
  bool _punching = false;

  @override
  void initState() {
    super.initState();
    _refresh();
    Push.events.addListener(_refresh); // a push arrived: update badge and lists
  }

  @override
  void dispose() {
    Push.events.removeListener(_refresh);
    super.dispose();
  }

  Future<void> _refresh() async {
    unawaited(Offline.I.sync());
    try {
      final c = await Api.I.get('/notifications/unread-count');
      final ins = Session.I.can('dashboard.read') ? await Api.I.get('/dashboard/insights') : null;
      Map<String, dynamic>? me;
      if (Session.I.on('attendance')) {
        try {
          me = await Api.I.get('/attendance/me') as Map<String, dynamic>?;
        } catch (_) {}
      }
      if (!mounted) return;
      setState(() {
        _unread = (c?['count'] as num?)?.toInt() ?? 0;
        _attention = (ins?['attention'] as List?) ?? const [];
        _me = me;
      });
      await Session.I.loadBootstrap();
    } catch (_) {}
  }

  List<_Tile> _tiles() {
    final s = Session.I;
    return [
      if (s.can('dashboard.read') && s.can('projects.view_all')) _Tile('Dashboard', Icons.insights, brand, (_) => const DashboardScreen()),
      if (s.allowed('attendance', 'attendance.read')) _Tile('Attendance', Icons.how_to_reg, Colors.green, (_) => const AttendanceScreen()),
      if (s.allowed('projects', 'projects.read')) _Tile('Projects', Icons.apartment, Colors.indigo, (_) => const ProjectsScreen()),
      if (s.allowed('projects', 'projects.read')) _Tile('My tasks', Icons.task_alt, Colors.deepPurple, (_) => const MyTasksScreen()),
      if (s.allowed('finance', 'finance.petty_cash')) _Tile('Site expenses', Icons.account_balance_wallet_outlined, Colors.orange, (_) => const SiteExpensesScreen()),
      if (s.on('inspections')) _Tile('Site Inspection', Icons.fact_check, Colors.teal, (_) => const InspectionsScreen()),
      if (s.on('inspections')) _Tile('My Issues', Icons.build_circle_outlined, Colors.red, (_) => const MyIssuesScreen()),
      if (s.allowed('materials', 'materials.read')) _Tile('Materials', Icons.inventory_2_outlined, Colors.brown, (_) => const MaterialsScreen()),
      if (s.allowed('queries', 'queries.read')) _Tile('Queries', Icons.forum_outlined, Colors.blue, (_) => const QueriesScreen()),
    ];
  }

  Future<void> _punch(String kind) async {
    final rules = (_me?['rules'] as Map?) ?? const {};
    setState(() => _punching = true);
    try {
      // GPS: always try; required when the company turned it on.
      GpsFix? fix;
      try {
        fix = await currentFix();
      } catch (e) {
        if (rules['requireGps'] == true) rethrow;
      }
      // Selfie when required.
      String? photo;
      if (rules['requireSelfie'] == true) {
        photo = await takeSelfie();
        if (photo == null) throw 'A selfie is needed to ${kind == 'in' ? 'check in' : 'check out'}.';
      }
      final body = {
        ...?fix?.toJson(),
        'photo': ?photo,
        'at': DateTime.now().toIso8601String(), // keeps the real time if sent later
      };
      final r = await Api.I.post('/attendance/me/check-$kind', body) as Map<String, dynamic>;
      if (mounted) {
        setState(() => _me = r);
        final rec = r['record'] as Map?;
        final away = rec?['offsite'] == true;
        toast(context, '${kind == 'in' ? 'Checked in' : 'Checked out'}${away ? ' — outside the site (${rec?['checkInDist']} m)' : ''}');
      }
    } on SavedOffline catch (e) {
      // No signal: show it as done; the outbox sends it with the original time.
      if (mounted) {
        final now = TimeOfDay.now();
        final hhmm = '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}';
        setState(() {
          final rec = Map<String, dynamic>.from((_me?['record'] as Map?) ?? {});
          rec[kind == 'in' ? 'checkIn' : 'checkOut'] = hhmm;
          _me = {...?_me, 'record': rec};
        });
        toast(context, e.message);
      }
    } on ApiException catch (e) {
      if (mounted) toast(context, e.message, error: true);
    } catch (e) {
      if (mounted) toast(context, '$e', error: true);
    } finally {
      if (mounted) setState(() => _punching = false);
    }
  }

  // Brown "hero" card: today's check-in status with one big action.
  Widget _checkInCard() {
    final r = _me?['record'] as Map?;
    final start = (_me?['rules'] as Map?)?['workStart'] ?? '';
    final inAt = r?['checkIn'];
    final outAt = r?['checkOut'];
    final title = inAt == null ? 'Not checked in' : outAt == null ? 'Checked in $inAt' : 'Done for today';
    final rules = (_me?['rules'] as Map?) ?? const {};
    final proof = [if (rules['requireGps'] == true) 'location', if (rules['requireSelfie'] == true) 'selfie'];
    final sub = inAt == null
        ? 'Work starts $start${proof.isEmpty ? '' : ' · ${proof.join(' + ')} needed'}'
        : '${r!['late'] == true ? 'Late · ' : ''}In $inAt${outAt != null ? ' · Out $outAt' : ''}';
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(18),
        gradient: const LinearGradient(colors: [brandDark, Color(0xFF7A4300)], begin: Alignment.topLeft, end: Alignment.bottomRight),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('My attendance today', style: TextStyle(color: Color(0xBFFFE7A8), fontSize: 12)),
              const SizedBox(height: 2),
              Text(title, style: const TextStyle(color: Colors.white, fontSize: 21, fontWeight: FontWeight.w700, letterSpacing: -0.3)),
              const SizedBox(height: 2),
              Text(sub, style: const TextStyle(color: Color(0xBFFFE7A8), fontSize: 12)),
            ]),
          ),
          Container(
            width: 46,
            height: 46,
            decoration: BoxDecoration(color: inAt == null ? Colors.white24 : brand, shape: BoxShape.circle),
            child: Icon(inAt == null ? Icons.fingerprint : Icons.check, color: inAt == null ? Colors.white : brandDark, size: 24),
          ),
        ]),
        if (outAt == null) ...[
          const SizedBox(height: 12),
          inAt == null
              ? FilledButton(onPressed: _punching ? null : () => _punch('in'), child: const Text('Check in'))
              : FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: Colors.white.withValues(alpha: 0.14), foregroundColor: Colors.white),
                  onPressed: _punching ? null : () => _punch('out'),
                  child: const Text('Check out'),
                ),
        ],
      ]),
    );
  }

  void _open(WidgetBuilder b) => Navigator.push(context, MaterialPageRoute(builder: b)).then((_) => _refresh());

  void _openAttention(Map a) {
    final kind = '${a['kind']}';
    final s = Session.I;
    WidgetBuilder? b;
    if (kind == 'queries' && s.on('queries')) b = (_) => const QueriesScreen(initialScope: 'assigned');
    if (kind == 'queries_answered' && s.on('queries')) b = (_) => const QueriesScreen(initialScope: 'mine');
    if (kind == 'inspections_assigned' && s.on('inspections')) b = (_) => const InspectionsScreen();
    if (kind == 'issues') b = (_) => const MyIssuesScreen();
    if ((kind == 'material_requests' || kind == 'dispatch' || kind == 'low_stock') && s.on('materials')) b = (_) => const MaterialsScreen();
    if (kind == 'attendance' && s.on('attendance')) b = (_) => const AttendanceScreen();
    if ((kind == 'late_projects' || kind == 'approvals') && s.on('projects')) b = (_) => const ProjectsScreen();
    if (b != null) _open(b);
  }

  @override
  Widget build(BuildContext context) {
    final s = Session.I;
    final tiles = _tiles();
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${s.company?['name'] ?? 'reyOne'}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
          Text('Hi, ${s.name.split(' ').first}', style: const TextStyle(fontSize: 12, color: Colors.grey)),
        ]),
        actions: [
          IconButton(
            tooltip: 'Notifications',
            onPressed: () => _open((_) => const NotificationsScreen()),
            icon: Badge(isLabelVisible: _unread > 0, label: Text(_unread > 9 ? '9+' : '$_unread'), child: const Icon(Icons.notifications_outlined)),
          ),
          PopupMenuButton<String>(
            onSelected: (v) async {
              if (v == 'logout') {
                await Push.unregister();
                await Session.I.logout();
              }
            },
            itemBuilder: (_) => [
              PopupMenuItem(enabled: false, child: Text(s.name)),
              const PopupMenuItem(value: 'logout', child: Text('Sign out')),
            ],
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          const OfflineBanner(),
          if (_me?['enabled'] == true) ...[_checkInCard(), const SizedBox(height: 8)],
          if (_attention.isNotEmpty) ...[
            const SectionTitle('Needs your attention'),
            for (final a in _attention)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Card(
                  child: ListTile(
                    leading: Icon(Icons.priority_high, color: a['tone'] == 'red' ? Colors.red : a['tone'] == 'amber' ? Colors.orange : Colors.blue),
                    title: Text('${a['label']}', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500)),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => _openAttention(a as Map),
                  ),
                ),
              ),
          ],
          const SectionTitle('Work'),
          if (tiles.isEmpty)
            const Card(child: Padding(padding: EdgeInsets.all(20), child: Text('No mobile features are enabled for your role. Contact your administrator.')))
          else
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 12,
              crossAxisSpacing: 12,
              childAspectRatio: 1.35,
              children: [
                for (final t in tiles)
                  Card(
                    child: InkWell(
                      borderRadius: BorderRadius.circular(14),
                      onTap: () => _open(t.builder),
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                          Container(
                            padding: const EdgeInsets.all(8),
                            decoration: BoxDecoration(color: t.color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10)),
                            child: Icon(t.icon, color: t.color),
                          ),
                          Text(t.title, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15)),
                        ]),
                      ),
                    ),
                  ),
              ],
            ),
          const SizedBox(height: 24),
          Center(child: Text('Signed in to ${Api.I.baseUrl}', style: const TextStyle(fontSize: 11, color: Colors.grey))),
          const SizedBox(height: 4),
          const Center(child: Text('reyOne Site', style: TextStyle(fontSize: 11, color: brand))),
        ]),
      ),
    );
  }
}


/// Offline / sync status: shown only when something is waiting or the data is a saved copy.
class OfflineBanner extends StatelessWidget {
  const OfflineBanner({super.key});
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: Offline.I,
        builder: (context, _) {
          final o = Offline.I;
          if (o.pending == 0 && o.failed.isEmpty && !o.showingCache) return const SizedBox.shrink();
          final waiting = o.pending > 0;
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Card(
              color: (o.failed.isNotEmpty ? bad : brand).withValues(alpha: 0.10),
              child: ListTile(
                leading: o.syncing
                    ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))
                    : Icon(waiting || o.showingCache ? Icons.cloud_off : Icons.error_outline, color: o.failed.isNotEmpty ? bad : brandDark),
                title: Text(
                  o.failed.isNotEmpty
                      ? '${o.failed.length} change${o.failed.length > 1 ? 's' : ''} could not be saved'
                      : waiting
                          ? '${o.pending} change${o.pending > 1 ? 's' : ''} waiting to send'
                          : 'You are offline — showing saved data',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                subtitle: Text(o.failed.isNotEmpty
                    ? o.failed.map((f) => '${f['label']}: ${f['error']}').join('\n')
                    : waiting
                        ? o.queue.map((q) => q['label']).toSet().join(', ')
                        : 'Changes you make are saved on this phone and sent when you reconnect.'),
                trailing: o.failed.isNotEmpty
                    ? TextButton(onPressed: o.clearFailed, child: const Text('Dismiss'))
                    : waiting
                        ? TextButton(onPressed: o.syncing ? null : o.sync, child: const Text('Send now'))
                        : null,
              ),
            ),
          );
        },
      );
}
