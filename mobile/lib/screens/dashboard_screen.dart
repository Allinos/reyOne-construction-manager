import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/push.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../core/widgets.dart';
import 'projects_screen.dart';

/// Owner / admin overview on the phone — view only. Day-to-day work (entering
/// bills, editing projects, settings) stays on the desktop web panel.
/// Each block appears only when the module is on and the role may see it.
class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});
  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  final _key = GlobalKey<AsyncViewState<Map<String, dynamic>>>();

  @override
  void initState() {
    super.initState();
    Push.events.addListener(_reload);
  }

  @override
  void dispose() {
    Push.events.removeListener(_reload);
    super.dispose();
  }

  void _reload() => _key.currentState?.reload();

  static String _short(dynamic v) {
    final n = (v is num ? v : num.tryParse('$v') ?? 0).toDouble();
    final sym = Session.I.currency == 'INR' ? '₹' : '';
    final a = n.abs();
    if (Session.I.currency == 'INR') {
      if (a >= 1e7) return '$sym${(n / 1e7).toStringAsFixed(2)} Cr';
      if (a >= 1e5) return '$sym${(n / 1e5).toStringAsFixed(1)} L';
      if (a >= 1e3) return '$sym${(n / 1e3).toStringAsFixed(1)}k';
    }
    return money(n);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Dashboard')),
      body: AsyncView<Map<String, dynamic>>(
        key: _key,
        load: () async => (await Api.I.get('/dashboard/insights') as Map).cast<String, dynamic>(),
        builder: (context, d, reload) => RefreshIndicator(
          onRefresh: reload,
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: _blocks(context, d)),
        ),
      ),
    );
  }

  List<Widget> _blocks(BuildContext context, Map<String, dynamic> d) {
    final fin = d['finance'] as Map?;
    final att = d['attendance'] as Map?;
    final prj = d['projects'] as Map?;
    final mat = d['materials'] as Map?;
    final qry = d['queries'] as Map?;
    final ins = d['inspections'] as Map?;

    final kpis = <Widget>[
      if (fin != null) ...[
        _Kpi('Received this month', _short(fin['collectedThisMonth']), Icons.south_west, ok,
            sub: 'Last month ${_short(fin['collectedLastMonth'])}'),
        _Kpi('Spent this month', _short(fin['expensesThisMonth']), Icons.north_east, bad),
        _Kpi('Client dues', _short(fin['outstanding']), Icons.account_balance_wallet_outlined, accent,
            sub: (fin['overdue'] as num? ?? 0) > 0 ? 'Overdue ${_short(fin['overdue'])}' : 'Nothing overdue'),
      ],
      if (att != null)
        _Kpi('On site today', '${(att['present'] as num? ?? 0) + (att['half_day'] as num? ?? 0)}', Icons.groups_outlined, Colors.indigo,
            sub: 'of ${att['people']} · ${att['unmarked']} unmarked'),
      if (prj != null && fin == null)
        _Kpi('Active projects', '${prj['active']}', Icons.apartment, Colors.indigo, sub: 'Avg. progress ${prj['avgProgress']}%'),
    ];

    return [
      if (kpis.isNotEmpty)
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 1.45,
          children: kpis,
        ),
      if (att != null) ...[
        const SectionTitle('Attendance today'),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Row(mainAxisAlignment: MainAxisAlignment.spaceAround, children: [
              _Count('Present', att['present'], ok),
              _Count('Half day', att['half_day'], Colors.orange),
              _Count('Absent', att['absent'], bad),
              _Count('Leave', att['leave'], Colors.blue),
            ]),
          ),
        ),
      ],
      if (prj != null) ...[
        SectionTitle('Active projects', trailing: Text('${prj['active']} running · ${prj['avgProgress']}% avg', style: const TextStyle(fontSize: 12, color: muted))),
        for (final p in (prj['activeList'] as List? ?? const []).cast<Map>()) _ProjectRow(p, _short),
        if ((prj['activeList'] as List? ?? const []).isEmpty) const Card(child: ListTile(title: Text('No active projects'))),
        if ((prj['upcoming'] as List? ?? const []).isNotEmpty) ...[
          const SectionTitle('Handovers in the next 30 days'),
          Card(
            child: Column(children: [
              for (final u in (prj['upcoming'] as List).cast<Map>())
                ListTile(
                  dense: true,
                  title: Text('${u['name']}', maxLines: 1, overflow: TextOverflow.ellipsis),
                  subtitle: Text('${u['progress']}% done'),
                  trailing: Text(fmtDate(u['endDate']), style: const TextStyle(fontWeight: FontWeight.w600)),
                  onTap: () => _openProject(context, u['id']),
                ),
            ]),
          ),
        ],
      ],
      if (fin != null && (fin['dueSoon'] as List? ?? const []).isNotEmpty) ...[
        const SectionTitle('Client payments due'),
        Card(
          child: Column(children: [
            for (final i in (fin['dueSoon'] as List).cast<Map>())
              ListTile(
                dense: true,
                title: Text('${i['projectName']}', maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: Text('${i['title']} · ${fmtDate(i['dueDate'])}'),
                trailing: Text(money(i['balance']), style: TextStyle(fontWeight: FontWeight.w700, color: i['status'] == 'overdue' ? bad : null)),
              ),
          ]),
        ),
      ],
      if (mat != null || qry != null || ins != null) ...[
        const SectionTitle('Site'),
        Card(
          child: Column(children: [
            if (mat != null) ...[
              _Line(Icons.inventory_2_outlined, 'Materials at reorder level', '${mat['lowStockCount']}', (mat['lowStockCount'] as num? ?? 0) > 0),
              _Line(Icons.pending_actions, 'Material requests pending', '${mat['pendingRequests']}', false),
            ],
            if (qry != null) _Line(Icons.forum_outlined, 'Open queries', '${qry['open']}${(qry['urgent'] as num? ?? 0) > 0 ? ' · ${qry['urgent']} urgent' : ''}', (qry['urgent'] as num? ?? 0) > 0),
            if (ins != null) _Line(Icons.fact_check_outlined, 'Open inspection issues', '${ins['openIssues']}', (ins['openIssues'] as num? ?? 0) > 0),
          ]),
        ),
      ],
      const SizedBox(height: 14),
      const Text('View only. Make changes from the web panel on a computer.', textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: muted)),
    ];
  }

  static void _openProject(BuildContext context, dynamic id) {
    final pid = int.tryParse('$id');
    if (pid == null || !Session.I.on('projects')) return;
    Navigator.push(context, MaterialPageRoute(builder: (_) => ProjectDetailScreen(id: pid)));
  }
}

class _Kpi extends StatelessWidget {
  const _Kpi(this.label, this.value, this.icon, this.color, {this.sub});
  final String label;
  final String value;
  final IconData icon;
  final Color color;
  final String? sub;
  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
            Row(children: [
              Container(
                padding: const EdgeInsets.all(5),
                decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(8)),
                child: Icon(icon, size: 16, color: color),
              ),
              const SizedBox(width: 8),
              Expanded(child: Text(label, maxLines: 2, style: const TextStyle(fontSize: 11.5, color: muted, height: 1.2))),
            ]),
            FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(value, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -0.5))),
            if (sub != null) Text(sub!, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, color: muted)),
          ]),
        ),
      );
}

class _Count extends StatelessWidget {
  const _Count(this.label, this.value, this.color);
  final String label;
  final dynamic value;
  final Color color;
  @override
  Widget build(BuildContext context) => Column(children: [
        Text('${value ?? 0}', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: color)),
        Text(label, style: const TextStyle(fontSize: 11, color: muted)),
      ]);
}

class _Line extends StatelessWidget {
  const _Line(this.icon, this.label, this.value, this.hot);
  final IconData icon;
  final String label;
  final String value;
  final bool hot;
  @override
  Widget build(BuildContext context) => ListTile(
        dense: true,
        leading: Icon(icon, color: hot ? bad : muted),
        title: Text(label),
        trailing: Text(value, style: TextStyle(fontWeight: FontWeight.w700, color: hot ? bad : null)),
      );
}

class _ProjectRow extends StatelessWidget {
  const _ProjectRow(this.p, this.short);
  final Map p;
  final String Function(dynamic) short;
  @override
  Widget build(BuildContext context) {
    final progress = ((p['progress'] as num?) ?? 0).toDouble();
    final late = p['late'] == true;
    final contract = (p['contract'] as num?) ?? 0;
    final spent = (p['spent'] as num?) ?? 0;
    final over = contract > 0 && spent > contract;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Card(
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: () => _DashboardScreenState._openProject(context, p['id']),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(child: Text('${p['name']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700))),
                if (late || over)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                    decoration: BoxDecoration(color: bad.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(20)),
                    child: Text(late ? 'Late' : 'Over budget', style: const TextStyle(fontSize: 11, color: bad, fontWeight: FontWeight.w600)),
                  ),
              ]),
              const SizedBox(height: 2),
              Text([p['stage'] ?? 'No stage', if (p['clientName'] != null) p['clientName']].join(' · '), style: const TextStyle(fontSize: 12, color: muted)),
              const SizedBox(height: 8),
              ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: LinearProgressIndicator(value: progress / 100, minHeight: 6, color: late ? bad : brand, backgroundColor: line),
              ),
              const SizedBox(height: 6),
              Row(children: [
                Text('${progress.round()}%', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                const Spacer(),
                if (contract > 0) Text('Spent ${short(spent)} of ${short(contract)}', style: TextStyle(fontSize: 12, color: over ? bad : muted)),
                if (contract == 0 && p['endDate'] != null) Text('Due ${fmtDate(p['endDate'])}', style: const TextStyle(fontSize: 12, color: muted)),
              ]),
            ]),
          ),
        ),
      ),
    );
  }
}
