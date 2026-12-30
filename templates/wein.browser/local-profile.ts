import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { link, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Keys stay on the Pi host. Publish only complete files, even across sessions.
async function publish(path: string, data: Buffer, replace: boolean) {
	const tmp = path + '.' + randomUUID() + '.tmp';
	try {
		await writeFile(tmp, data, { flag: 'wx', mode: 0o600 });
		if (replace) await rename(tmp, path);
		else await link(tmp, path);
	} finally { await unlink(tmp).catch(() => {}); }
}
async function key(dir: string, create: boolean) {
	const file = join(dir, '.local-key');
	try { return await readFile(file); }
	catch (e: any) { if (!create || e.code !== 'ENOENT') throw e; }
	try { await publish(file, randomBytes(32), false); }
	catch (e: any) { if (e.code !== 'EEXIST') throw e; }
	return readFile(file);
}
function aad(name: string) { return Buffer.from('pi-browser/local/1/' + name.toLowerCase()); }
export async function saveLocal(dir: string, name: string, state: unknown, replace: boolean) {
	const data = Buffer.from(JSON.stringify(state));
	if (data.length > 4_900_000) throw Error('Profile too large');
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', await key(dir, !replace), iv);
	cipher.setAAD(aad(name));
	const body = Buffer.concat([cipher.update(data), cipher.final()]);
	await publish(join(dir, name + '.local'), Buffer.concat([iv, cipher.getAuthTag(), body]), replace);
}
export async function readLocal(dir: string, name: string) {
	const data = await readFile(join(dir, name + '.local'));
	const cipher = createDecipheriv('aes-256-gcm', await key(dir, false), data.subarray(0, 12));
	cipher.setAAD(aad(name));
	cipher.setAuthTag(data.subarray(12, 28));
	return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString());
}
