function required(name) {
  if (process.env[name] !== 'true') {
    throw new Error(`Production gate missing evidence: ${name}`);
  }
}

const evidence = [
  'HARDWARE_VALIDATED',
  'PRINTER_HARDWARE_VALIDATED',
  'GST_CA_APPROVED',
  'VERCEL_TIER_VERIFIED',
  'STAGING_TESTING_PASSED',
  'ROLLBACK_DRILL_PASSED',
  'OWNER_PRODUCTION_APPROVAL',
];

for (const name of evidence) required(name);
console.log('Production gate evidence satisfied');
