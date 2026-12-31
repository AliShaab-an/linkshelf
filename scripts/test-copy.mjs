// A copy of the release build that has the Chrome Web Store ID, for trying it against the live server,
// which answers no other ID. Load it in a separate Chrome profile. Never upload it.
import fs from 'node:fs/promises';

/** The store version's public key, taken from the published package. Not a secret. */
const STORE_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAi00knZYJZVs6JZtBjmFWErR6zNiwvyqTMnDl0zDiuz7AEKKeJ/LPtsFL2M/Y3Yvd5yqWPxiKCUyOgj2njgaTJNTZ8O1rxghcCnCyH8HzUYvPL5e1xxM3chT1E6AVu+V2bI0PTANpKH0HwgCuAnOK3LPGfaTWpFmDLTPnHsY0sK9NCvWKrlZFXb3642kpysjompj0jl6Ezu9knYRtWCA0jiKC6EubG18lGS29bmCgaEYymRXw28mo0g2qqoUOMUPMltPRR7rkLbKRoKeV7Aw743qJ8G5TK2xKxbgiB7VdxvzwXmMRbPLNyppCNDx9UUPyNE6rcdAXxP91GQmjikDC8wIDAQAB';
const target = '.output/test-copy';

await fs.rm(target, { recursive: true, force: true });
await fs.cp('.output/chrome-mv3', target, { recursive: true });
const manifest = JSON.parse(await fs.readFile(`${target}/manifest.json`, 'utf8'));
await fs.writeFile(`${target}/manifest.json`, JSON.stringify({ ...manifest, name: `${manifest.name} (test copy)`, key: STORE_KEY }, null, 2));
console.log(`${target}: LinkShelf ${manifest.version} with the store ID. Use a separate Chrome profile.`);
