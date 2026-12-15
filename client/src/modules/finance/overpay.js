import { formatMoney } from '../../lib/format';

// Saves a client payment; if the server says it would take the total received
// past the contract value, asks the user before saving it anyway. Returns
// false when the user backs out.
export async function saveWithOverpayCheck(save, confirm, currency) {
  try {
    await save({});
    return true;
  } catch (err) {
    const d = err?.response?.data?.error?.details;
    if (err?.response?.status !== 409 || d?.code !== 'OVERPAYMENT') throw err;
    const ok = await confirm({
      title: 'More than the contract value',
      message: `Payments received would become ${formatMoney(d.after, currency)}, which is ${formatMoney(d.excess, currency)} more than the contract value of ${formatMoney(d.contract, currency)}. Check the amount and project. Save only if this is extra work or a deliberate advance.`,
      confirmLabel: 'Save anyway',
      danger: false,
    });
    if (!ok) return false;
    await save({ confirmOverpay: true });
    return true;
  }
}
