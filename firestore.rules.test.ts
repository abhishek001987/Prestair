import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules covers every collection in firebase-blueprint.json and enforces the Eight Pillars', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
    firestore: Record<string, unknown>;
  };

  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /isValidId\(/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /!\(existing\(\)\.status in \['Closed', 'Cancelled'\]\)/);

  // Verify every collection in firebase-blueprint.json has an explicit match block
  for (const collectionPath of Object.keys(blueprint.firestore)) {
    const cleanPath = collectionPath.replace(/^\//, '');
    assert.ok(
      rules.includes(`match /${cleanPath}`),
      `Missing match block in firestore.rules for ${collectionPath}`
    );
  }

  // Verify Dirty Dozen protections: no blanket isSignedIn() list rules, immutable audit logs
  assert.doesNotMatch(rules, /allow list:\s*if isSignedIn\(\);/);
  assert.match(rules, /match \/audit_logs\/\{logId\}[\s\S]*allow update: if false;[\s\S]*allow delete: if false;/);
});
