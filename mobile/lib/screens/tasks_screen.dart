import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/widgets.dart';
import 'projects_screen.dart';

/// Everything assigned to me across all projects; tick a task to finish it.
class MyTasksScreen extends StatefulWidget {
  const MyTasksScreen({super.key});
  @override
  State<MyTasksScreen> createState() => _MyTasksScreenState();
}

class _MyTasksScreenState extends State<MyTasksScreen> {
  final _key = GlobalKey<AsyncViewState<Map<String, dynamic>>>();
  bool _all = false;

  Future<void> _toggle(Map t) async {
    final done = t['status'] == 'completed';
    final ok = await guard(
      context,
      () => Api.I.patch('/projects/${t['projectId']}/phases/${t['phaseId']}/tasks/${t['id']}', {'status': done ? 'pending' : 'completed'}),
      success: done ? 'Task reopened' : 'Task done',
    );
    if (ok) _key.currentState?.reload();
  }

  ({String text, Color color})? _due(dynamic deadline, bool done) {
    if (deadline == null || done) return null;
    final d = DateTime.tryParse('$deadline');
    if (d == null) return null;
    final today = DateTime.now();
    final days = DateTime(d.year, d.month, d.day).difference(DateTime(today.year, today.month, today.day)).inDays;
    if (days < 0) return (text: '${-days}d late', color: Colors.red);
    if (days == 0) return (text: 'Due today', color: Colors.orange);
    if (days <= 7) return (text: 'In ${days}d', color: Colors.orange);
    return null;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('My tasks'), actions: [
        TextButton(
          onPressed: () {
            setState(() => _all = !_all);
            _key.currentState?.reload();
          },
          child: Text(_all ? 'Open only' : 'Show done'),
        ),
      ]),
      body: AsyncView<Map<String, dynamic>>(
        key: _key,
        load: () async => (await Api.I.get('/projects/my-tasks', query: {'status': _all ? 'all' : 'open'})) as Map<String, dynamic>,
        builder: (context, data, reload) {
          final tasks = (data['tasks'] as List).cast<Map<String, dynamic>>();
          final stages = (data['stages'] as List).cast<Map<String, dynamic>>();
          if (tasks.isEmpty && stages.isEmpty) {
            return ListView(children: const [SizedBox(height: 80), EmptyView('Nothing assigned to you', icon: Icons.task_alt)]);
          }
          return ListView(padding: const EdgeInsets.fromLTRB(12, 4, 12, 24), children: [
            SectionTitle('Tasks (${tasks.length})'),
            if (tasks.isEmpty) const Padding(padding: EdgeInsets.all(12), child: Text('All done.', style: TextStyle(color: Colors.grey))),
            for (final t in tasks)
              Card(
                child: ListTile(
                  leading: Checkbox(value: t['status'] == 'completed', onChanged: (_) => _toggle(t)),
                  title: Text('${t['title']}', style: TextStyle(decoration: t['status'] == 'completed' ? TextDecoration.lineThrough : null)),
                  subtitle: Text('${t['projectName']} · ${t['phaseName']}${t['deadline'] != null ? ' · ${fmtDate(t['deadline'])}' : ''}'),
                  trailing: () {
                    final d = _due(t['deadline'], t['status'] == 'completed');
                    return d == null ? null : Chip2(d.text, color: d.color);
                  }(),
                  onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ProjectDetailScreen(id: t['projectId'] as int))).then((_) => reload()),
                ),
              ),
            if (stages.isNotEmpty) SectionTitle('Stages you lead (${stages.length})'),
            for (final s in stages)
              Card(
                child: ListTile(
                  leading: const Icon(Icons.flag_outlined),
                  title: Text('${s['name']}'),
                  subtitle: Text('${s['projectName']} · ${s['tasksDone']} of ${s['tasksTotal']} tasks done'),
                  trailing: s['deadline'] != null ? Text(fmtDate(s['deadline']), style: const TextStyle(fontSize: 12)) : null,
                  onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ProjectDetailScreen(id: s['projectId'] as int))).then((_) => reload()),
                ),
              ),
          ]);
        },
      ),
    );
  }
}
