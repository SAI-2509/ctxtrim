import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { collectBudget } from '../src/budget.js';
import { countTokens } from '../src/tokenizer.js';

const DEMO_MARKER = 'ctxtrim generated demo repository v1';
const TARGET = resolve('/tmp/ctxtrim-demo');

function git(args: string[]): void {
  execFileSync('git', args, { cwd: TARGET, stdio: 'inherit' });
}

function write(path: string, contents: string): void {
  const fullPath = join(TARGET, path);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, contents, 'utf8');
}

function makeLockfile(packageCount: number): string {
  const packages: Record<string, unknown> = {
    '': { name: 'ctxtrim-demo', version: '1.0.0', lockfileVersion: 3 },
  };
  for (let index = 0; index < packageCount; index += 1) {
    const id = String(index).padStart(4, '0');
    packages[`node_modules/@demo/runtime-${id}`] = {
      version: `4.${index % 20}.${index % 7}`,
      resolved: `https://registry.npmjs.org/@demo/runtime-${id}/-/runtime-${id}.tgz`,
      integrity: 'sha512-Y3R4aW10cmltLWRlbW8tZGVwZW5kZW5jeS1maXh0dXJlLXN1bW1hcnk=',
      dev: index % 3 === 0,
      dependencies: { 'tiny-helper': '^2.4.0' },
    };
  }
  return `${JSON.stringify({ name: 'ctxtrim-demo', version: '1.0.0', lockfileVersion: 3, requires: true, packages }, null, 2)}\n`;
}

function closestTokenCount<T>(build: (count: number) => T, textOf: (value: T) => string, target: number, maxCount: number): T {
  let low = 0;
  let high = maxCount;
  let best = build(0);
  let bestDelta = Math.abs(countTokens(textOf(best)) - target);
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const candidate = build(middle);
    const delta = Math.abs(countTokens(textOf(candidate)) - target);
    if (delta < bestDelta) {
      best = candidate;
      bestDelta = delta;
    }
    if (countTokens(textOf(candidate)) < target) low = middle + 1;
    else high = middle - 1;
  }
  return best;
}

function makeGeneratedBundle(moduleCount: number): string {
  const modules = Array.from({ length: moduleCount }, (_, index) =>
    `${index}:function(e,t,n){const r="billing-runtime-${index}";e.exports={name:r,version:"1.4.${index % 9}",enabled:${index % 2 === 0}};}`,
  ).join(',');
  return `(()=>{const modules={${modules}};globalThis.__demoBundle=modules;})();\n`;
}

function makeSnapshot(snapshotCount: number): string {
  const lines = Array.from({ length: snapshotCount }, (_, index) =>
    `exports[\`BillingPanel renders invoice ${String(index).padStart(4, '0')}\`] = \`<section data-state="settled"><span>Invoice ${index}</span><strong>$${(index * 17.35).toFixed(2)}</strong></section>\`;`,
  );
  return `// Generated component snapshots. Do not edit by hand.\n${lines.join('\n')}\n`;
}

function makeLog(): string {
  const candidates = ['health-check OK', 'health OK', 'health-check /health OK', 'INFO health check OK'];
  const measuredCandidates = candidates
    .map((candidate) => ({ candidate, tokens: countTokens(Array.from({ length: 5_000 }, () => candidate).join('\n')) }))
    .filter((candidate) => candidate.tokens >= 10_000)
    .sort((left, right) => left.tokens - right.tokens);
  const healthLine = measuredCandidates[0]?.candidate ?? candidates[candidates.length - 1]!;
  const lines = Array.from({ length: 4_991 }, () => healthLine);
  lines.splice(620, 0, '\u001b[33mWARN payment provider latency above 900ms for invoice inv-4207\u001b[0m');
  lines.splice(1_310, 0, '\u001b[31mERROR invoice settlement failed: provider returned HTTP 502\u001b[0m');
  lines.splice(1_311, 0, 'request id=req-4207 account=acct-north-14 retry=2');
  lines.splice(1_312, 0, '    at settleInvoice (src/billing.ts:184:17)');
  lines.splice(1_313, 0, '    at processRequest (node_modules/fastify/lib/handleRequest.js:91:8)');
  lines.splice(1_314, 0, '    at preHandlerCallback (node_modules/fastify/lib/hooks.js:102:11)');
  lines.splice(1_315, 0, '    at AsyncResource.runInAsyncScope (node:async_hooks:203:9)');
  lines.splice(1_316, 0, '    at Router.lookup (node_modules/find-my-way/index.js:532:14)');
  lines.splice(3_200, 0, '\u001b[33mWARNING retry scheduled for invoice inv-9912 after provider timeout\u001b[0m');
  const exactFiveThousand = lines.slice(0, 5_000);
  return `${exactFiveThousand.join('\n')}\n`;
}

const initialBilling = `export interface Invoice { id: string; amount: number; currency: string }\n\nexport async function charge(invoice: Invoice): Promise<void> {\n  throw new Error(\`Not implemented: \${invoice.id}\`);\n}\n`;

const billingSource = `export type Currency = 'USD' | 'EUR' | 'GBP' | 'CAD';

export interface InvoiceLine {
  sku: string;
  description: string;
  quantity: number;
  unitAmount: number;
  taxRate: number;
}

export interface Invoice {
  id: string;
  customerId: string;
  currency: Currency;
  lines: InvoiceLine[];
  discountPercent?: number;
  idempotencyKey: string;
}

export interface ChargeRequest {
  invoiceId: string;
  customerId: string;
  amount: number;
  currency: Currency;
  idempotencyKey: string;
  metadata: Record<string, string>;
}

export interface ChargeResult {
  providerChargeId: string;
  status: 'succeeded' | 'pending';
  amount: number;
  currency: Currency;
}

export interface PaymentProvider {
  createCharge(request: ChargeRequest): Promise<ChargeResult>;
}

export interface BillingRepository {
  findChargeByKey(key: string): Promise<ChargeResult | undefined>;
  saveCharge(key: string, result: ChargeResult): Promise<void>;
}

export class BillingError extends Error {
  constructor(message: string, readonly code: string, readonly invoiceId?: string) {
    super(message);
    this.name = 'BillingError';
  }
}

function assertInvoice(invoice: Invoice): void {
  if (!invoice.id.trim()) throw new BillingError('Invoice id is required', 'INVALID_INVOICE');
  if (!invoice.customerId.trim()) throw new BillingError('Customer id is required', 'INVALID_CUSTOMER', invoice.id);
  if (!invoice.idempotencyKey.trim()) throw new BillingError('Idempotency key is required', 'INVALID_IDEMPOTENCY_KEY', invoice.id);
  if (invoice.lines.length === 0) throw new BillingError('Invoice must contain at least one line', 'EMPTY_INVOICE', invoice.id);
  if (invoice.discountPercent !== undefined && (invoice.discountPercent < 0 || invoice.discountPercent > 100)) {
    throw new BillingError('Discount must be between 0 and 100 percent', 'INVALID_DISCOUNT', invoice.id);
  }
  for (const line of invoice.lines) {
    if (!line.sku.trim() || line.quantity <= 0 || line.unitAmount < 0 || line.taxRate < 0) {
      throw new BillingError('Invoice contains an invalid line item', 'INVALID_LINE', invoice.id);
    }
  }
}

function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function calculateInvoiceTotal(invoice: Invoice): number {
  assertInvoice(invoice);
  const subtotal = invoice.lines.reduce((sum, line) => sum + line.quantity * line.unitAmount, 0);
  const tax = invoice.lines.reduce((sum, line) => sum + line.quantity * line.unitAmount * line.taxRate, 0);
  const discount = subtotal * ((invoice.discountPercent ?? 0) / 100);
  return roundMoney(Math.max(0, subtotal + tax - discount));
}

export class BillingService {
  constructor(private readonly provider: PaymentProvider, private readonly repository: BillingRepository) {}

  async charge(invoice: Invoice): Promise<ChargeResult> {
    assertInvoice(invoice);
    const existing = await this.repository.findChargeByKey(invoice.idempotencyKey);
    if (existing) return existing;

    const amount = calculateInvoiceTotal(invoice);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BillingError('Invoice total must be greater than zero', 'INVALID_AMOUNT', invoice.id);
    }

    let result: ChargeResult;
    try {
      result = await this.provider.createCharge({
        invoiceId: invoice.id,
        customerId: invoice.customerId,
        amount,
        currency: invoice.currency,
        idempotencyKey: invoice.idempotencyKey,
        metadata: { invoiceId: invoice.id, customerId: invoice.customerId },
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Unknown provider error';
      throw new BillingError(\`Payment provider rejected invoice: \${detail}\`, 'PROVIDER_FAILURE', invoice.id);
    }

    if (result.amount !== amount || result.currency !== invoice.currency) {
      throw new BillingError('Provider response does not match the invoice total', 'PROVIDER_AMOUNT_MISMATCH', invoice.id);
    }
    await this.repository.saveCharge(invoice.idempotencyKey, result);
    return result;
  }
}
`;

function setup(): void {
  if (existsSync(TARGET)) {
    const markerPath = join(TARGET, '.ctxtrim-demo-marker');
    const marker = existsSync(markerPath) ? readFileSync(markerPath, 'utf8').trim() : '';
    if (marker !== DEMO_MARKER) {
      throw new Error(`Refusing to replace existing directory without the ctxtrim demo marker: ${TARGET}`);
    }
    rmSync(TARGET, { recursive: true, force: true });
  }

  mkdirSync(TARGET, { recursive: true });
  writeFileSync(join(TARGET, '.ctxtrim-demo-marker'), `${DEMO_MARKER}\n`);
  execFileSync('git', ['init', '-q'], { cwd: TARGET });
  execFileSync('git', ['config', 'user.name', 'ctxtrim demo'], { cwd: TARGET });
  execFileSync('git', ['config', 'user.email', 'demo@ctxtrim.local'], { cwd: TARGET });

  const initialLockfile = `${JSON.stringify({
    name: 'ctxtrim-demo', version: '1.0.0', lockfileVersion: 3, requires: true,
    packages: { '': { name: 'ctxtrim-demo', version: '1.0.0' } },
  }, null, 2)}\n`;
  const initialGenerated = '// Generated billing bundle.\n(()=>{globalThis.__demoBundle={};})();\n';
  const initialSnapshot = '// Generated snapshots.\nexports[`BillingPanel renders invoice`] = `<section />`;\n';
  write('package-lock.json', initialLockfile);
  write('dist/bundle.min.js', initialGenerated);
  write('tests/fixtures/billing.snap', initialSnapshot);
  write('src/billing.ts', initialBilling);
  git(['add', '.']);
  git(['commit', '-m', 'Create demo application baseline']);

  const lockfile = closestTokenCount(makeLockfile, (value) => value, 22_300, 4_000);
  write('package-lock.json', lockfile);
  const bundle = closestTokenCount(makeGeneratedBundle, (value) => value, 6_200, 4_000);
  const snapshot = closestTokenCount(makeSnapshot, (value) => value, 2_400, 1_000);
  write('dist/bundle.min.js', bundle);
  write('tests/fixtures/billing.snap', snapshot);
  write('src/billing.ts', billingSource);
  git(['add', 'package-lock.json', 'dist/bundle.min.js', 'tests/fixtures/billing.snap']);
  write('app.log', makeLog());

  const report = collectBudget({ cwd: TARGET, tabsFile: join(TARGET, 'no-tabs.json') });
  const counts = {
    lockfile: report.entries.filter((entry) => entry.source === 'diff' && entry.path === 'package-lock.json').reduce((sum, entry) => sum + entry.tokens, 0),
    generated: report.entries.filter((entry) => entry.source === 'diff' && (entry.path.startsWith('dist/') || entry.path.endsWith('.snap'))).reduce((sum, entry) => sum + entry.tokens, 0),
    billing: report.entries.filter((entry) => entry.source === 'diff' && entry.path === 'src/billing.ts').reduce((sum, entry) => sum + entry.tokens, 0),
    logs: report.entries.filter((entry) => entry.source === 'log').reduce((sum, entry) => sum + entry.tokens, 0),
  };

  process.stdout.write(`Demo repository created at ${TARGET}\n`);
  process.stdout.write(`Raw context: ${report.totalTokens.toLocaleString('en-US')} tokens\n`);
  process.stdout.write(`  package-lock.json: ${counts.lockfile.toLocaleString('en-US')} tokens\n`);
  process.stdout.write(`  generated files:  ${counts.generated.toLocaleString('en-US')} tokens\n`);
  process.stdout.write(`  app.log:          ${counts.logs.toLocaleString('en-US')} tokens\n`);
  process.stdout.write(`  src/billing.ts:   ${counts.billing.toLocaleString('en-US')} tokens\n\n`);
  process.stdout.write('Run the demo workflow:\n');
  process.stdout.write('  cd /tmp/ctxtrim-demo && node /path/to/ctxtrim/dist/cli.js budget --limit 8000 --emit\n');
  process.stdout.write(`Replace /path/to/ctxtrim with the absolute path to this project (${resolve(process.cwd())}).\n`);
}

setup();
