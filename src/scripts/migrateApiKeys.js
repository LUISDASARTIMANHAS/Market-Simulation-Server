import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { marketRepository } from '../data/marketRepository.js';
import { migrateMissingApiKeys } from '../services/apiKeyMigrationService.js';

function parseArgs(argv) {
  const args = new Set(argv);
  return {
    dryRun: args.has('--dry-run') || args.has('-n'),
    skipSystemAdmin: args.has('--skip-system-admin'),
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const report = await migrateMissingApiKeys({
    repository: marketRepository,
    dryRun: options.dryRun,
    adminToken: process.env.MARKET_ADMIN_TOKEN || null,
    skipSystemAdmin: options.skipSystemAdmin,
  });

  if (report.dryRun) {
    console.log('Modo simulação (--dry-run): nenhuma alteração foi gravada.');
  }

  console.log(
    JSON.stringify(
      {
        dryRun: report.dryRun,
        totalAccounts: report.totalAccounts,
        alreadyRegisteredCount: report.alreadyRegisteredCount,
        missingCount: report.missingCount,
        migratedCount: report.migratedCount,
        failedCount: report.failedCount,
        skipped: report.skipped,
        failed: report.failed,
        ...(report.dryRun ? { pending: report.pending } : {}),
      },
      null,
      2,
    ),
  );

  if (!report.dryRun && report.migrated.length > 0) {
    console.log('\nNOVAS CHAVES GERADAS (exibidas apenas uma vez — guarde em local seguro):');
    for (const item of report.migrated) {
      const role = item.isSystemAdmin ? 'system_admin' : item.isAdmin ? 'admin' : 'user';
      console.log(`- ${item.username} (${item.accountId}) [${role}]: Bearer ${item.apiKey}`);
    }
  }

  if (report.failedCount > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error('Falha na migração de chaves:', error.message);
    process.exitCode = 1;
  });
}
