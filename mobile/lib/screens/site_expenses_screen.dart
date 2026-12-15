import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/photos.dart';
import '../core/widgets.dart';

/// Petty cash: small spends at site (tea, auto fare, nails), with a bill photo.
/// Accounts are notified and tick each entry as checked.
class SiteExpensesScreen extends StatefulWidget {
  const SiteExpensesScreen({super.key});
  @override
  State<SiteExpensesScreen> createState() => _SiteExpensesScreenState();
}

class _SiteExpensesScreenState extends State<SiteExpensesScreen> {
  final _key = GlobalKey<AsyncViewState<Map<String, dynamic>>>();
  Map<String, dynamic>? _last;

  Future<void> _add() async {
    final projects = ((await Api.I.get('/finance/petty-cash/projects')) as List).cast<Map<String, dynamic>>();
    if (!mounted) return;
    if (projects.isEmpty) {
      toast(context, 'You are not assigned to a running project', error: true);
      return;
    }
    final cats = ((_last?['categories'] as List?) ?? const []).cast<String>();
    final limit = (_last?['limit'] as num?) ?? 0;
    int? projectId = projects.length == 1 ? projects.first['id'] as int : null;
    String? category;
    final amount = TextEditingController();
    final paidTo = TextEditingController();
    final note = TextEditingController();
    var withPhoto = true;
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, set) => Padding(
          padding: EdgeInsets.fromLTRB(16, 0, 16, MediaQuery.of(ctx).viewInsets.bottom + 16),
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              const Text('Add site expense', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              const SizedBox(height: 12),
              DropdownButtonFormField<int>(
                initialValue: projectId,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Project'),
                items: [for (final p in projects) DropdownMenuItem(value: p['id'] as int, child: Text('${p['name']}', overflow: TextOverflow.ellipsis))],
                onChanged: (v) => set(() => projectId = v),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: category,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Spent on'),
                items: [for (final c in cats) DropdownMenuItem(value: c, child: Text(c))],
                onChanged: (v) => set(() => category = v),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: amount,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                decoration: InputDecoration(labelText: 'Amount', helperText: limit > 0 ? 'Up to ${money(limit)} per entry' : null),
              ),
              const SizedBox(height: 10),
              TextField(controller: paidTo, decoration: const InputDecoration(labelText: 'Paid to', hintText: 'e.g., Auto driver, hardware shop')),
              const SizedBox(height: 10),
              TextField(controller: note, decoration: const InputDecoration(labelText: 'Note', hintText: 'e.g., Tea for 12 workers')),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                value: withPhoto,
                onChanged: (v) => set(() => withPhoto = v ?? true),
                title: const Text('Take a photo of the bill'),
              ),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Save')),
            ]),
          ),
        ),
      ),
    );
    final amt = double.tryParse(amount.text.trim()) ?? 0;
    if (ok != true || !mounted) return;
    if (projectId == null || category == null || amt <= 0) {
      toast(context, 'Choose the project, what it was spent on and the amount', error: true);
      return;
    }
    Map<String, dynamic>? saved;
    final done = await guard(context, () async {
      saved = (await Api.I.post('/finance/petty-cash', {
        'projectId': projectId,
        'category': category,
        'amount': amt,
        'date': isoDay(DateTime.now()),
        if (paidTo.text.trim().isNotEmpty) 'paidTo': paidTo.text.trim(),
        if (note.text.trim().isNotEmpty) 'notes': note.text.trim(),
      })) as Map<String, dynamic>?;
    }, success: 'Site expense saved');
    if (!done || !mounted) return;
    // Bill photo needs the saved entry (not possible while offline).
    if (withPhoto && saved?['id'] != null) {
      await guard(context, () => pickAndUpload(entityType: 'expense', entityId: saved!['id'] as int, tag: 'bill'), success: 'Bill photo added');
    }
    _key.currentState?.reload();
  }

  Future<void> _photo(Map e) async {
    await guard(context, () => pickAndUpload(entityType: 'expense', entityId: e['id'] as int, tag: 'bill'), success: 'Bill photo added');
  }

  Future<void> _delete(Map e) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Delete this entry?'),
        content: Text('${e['category']} · ${money(e['amount'])}'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Delete')),
        ],
      ),
    );
    if (yes != true || !mounted) return;
    if (await guard(context, () => Api.I.delete('/finance/petty-cash/${e['id']}'), success: 'Deleted')) _key.currentState?.reload();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Site expenses')),
      floatingActionButton: FloatingActionButton.extended(onPressed: _add, icon: const Icon(Icons.add), label: const Text('Add')),
      body: AsyncView<Map<String, dynamic>>(
        key: _key,
        load: () async {
          final d = (await Api.I.get('/finance/petty-cash')) as Map<String, dynamic>;
          _last = d;
          return d;
        },
        builder: (context, d, reload) {
          final items = (d['items'] as List).cast<Map<String, dynamic>>();
          return ListView(padding: const EdgeInsets.fromLTRB(12, 12, 12, 90), children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(children: [
                  Expanded(child: _stat('This month', money(d['total']))),
                  Expanded(child: _stat('Not yet checked', money(d['pendingTotal']), color: Colors.orange.shade800)),
                ]),
              ),
            ),
            if (items.isEmpty) const Padding(padding: EdgeInsets.only(top: 40), child: EmptyView('No site expenses this month', icon: Icons.account_balance_wallet_outlined)),
            for (final e in items)
              Card(
                child: ListTile(
                  title: Text('${e['category']}${e['paidTo'] != null ? ' · ${e['paidTo']}' : ''}'),
                  subtitle: Text('${e['projectName'] ?? ''} · ${fmtDate(e['date'])}${e['notes'] != null ? '\n${e['notes']}' : ''}'),
                  isThreeLine: e['notes'] != null,
                  trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                    Text(money(e['amount']), style: const TextStyle(fontWeight: FontWeight.w700)),
                    const SizedBox(height: 4),
                    e['reviewedAt'] != null ? const Chip2('Checked', color: Colors.green) : const Chip2('Not checked', color: Colors.orange),
                  ]),
                  onTap: () => showModalBottomSheet(
                    context: context,
                    showDragHandle: true,
                    builder: (c) => SafeArea(
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                        ListTile(leading: const Icon(Icons.photo_camera_outlined), title: const Text('Add bill photo'), onTap: () {
                          Navigator.pop(c);
                          _photo(e);
                        }),
                        if (e['reviewedAt'] == null)
                          ListTile(leading: const Icon(Icons.delete_outline, color: Colors.red), title: const Text('Delete'), onTap: () {
                            Navigator.pop(c);
                            _delete(e);
                          }),
                      ]),
                    ),
                  ),
                ),
              ),
          ]);
        },
      ),
    );
  }

  Widget _stat(String label, String value, {Color? color}) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: const TextStyle(fontSize: 12, color: Colors.grey)),
        const SizedBox(height: 2),
        Text(value, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: color)),
      ]);
}
