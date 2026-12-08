const { approvalSlots, withSignatureQrs } = require('../../../src/modules/purchase/purchase.signatures');
const L = require('../../../src/modules/purchase/purchase.pdfLayout');

describe('purchase PDF electronic signatures', () => {
  test('uses the saved approval levels and only signs recorded actions', async () => {
    const users = new Map([['u1', { name: 'Raga', title: 'Accounting' }]]);
    const doc = {
      approvalPlan: [{ name: 'Chief Finance' }, { name: 'Building Manager' }],
      approvals: [{ level: 0, by: 'u1', at: '2026-12-08T10:00:00.000Z' }],
    };
    const people = await withSignatureQrs('FPPBJ/2026/12/0001', approvalSlots(doc, users));
    expect(people).toHaveLength(2);
    expect(people[0]).toMatchObject({ name: 'Raga', title: 'Chief Finance', action: 'Disetujui' });
    expect(people[0].qr).toMatch(/^data:image\/png;base64,/);
    expect(people[1]).toMatchObject({ title: 'Building Manager' });
    expect(people[1].qr).toBeUndefined();
    const html = L.signatures(people);
    expect(html).toContain('secara elektronik');
    expect(html).toContain('8 Des 2026, 17:00 WIB');
    expect(html).toContain('Building Manager');
  });

  test('document header omits status and places document below company', () => {
    const html = L.head({
      company: { name: 'Demo Site' },
      title: 'PAYMENT REQUEST',
      number: 'PR/1',
      status: { label: 'Draf' },
    });
    expect(html).toContain('PAYMENT REQUEST');
    expect(html).not.toContain('Draf');
    expect(html.indexOf('Demo Site')).toBeLessThan(html.indexOf('PAYMENT REQUEST'));
  });
});
