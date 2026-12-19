// Keeps a PDF's password protection when Ink PDF saves it.
//
// When a protected file is opened, its lock is read once: the encryption dictionary (/Encrypt)
// and the file key that the password unlocks. On save, the new file is locked again with the
// same dictionary and key, so the same passwords open it (the open password and the owner
// password) and the same permissions apply. The lock lives in memory only; neither the password
// nor the key is ever written anywhere else.
//
// pdf-lib encrypts streams when it saves, but not strings, so strings are encrypted here.
// Not exported from the package root; imported by path (bundled from the same ES build as the root).
import { CipherTransformFactory } from '../../../node_modules/@cantoo/pdf-lib/es/core/crypto.js';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFSecurity,
  PDFStream,
  PDFString,
  type PDFContext,
  type PDFObject,
} from '@cantoo/pdf-lib';

export interface Lock {
  /** The /Encrypt entries, as literals for PDFContext.obj (strings stay PDF strings). */
  entries: Record<string, any>;
  V: number;
  keyBits: number;
  /** First part of the file /ID: the key depends on it. */
  id: Uint8Array;
  key: Uint8Array;
}

/** Reads the lock of a protected file: null when the file is not protected, 'unsupported' when its lock can't be kept. */
export async function readLock(bytes: Uint8Array, password = ''): Promise<Lock | 'unsupported' | null> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false } as any);
  const ctx = doc.context;
  const enc = ctx.lookup(ctx.trailerInfo.Encrypt);
  if (!(enc instanceof PDFDict)) return null;
  if (enc.get(PDFName.of('Filter')) !== PDFName.of('Standard')) return 'unsupported';
  const V = (enc.lookup(PDFName.of('V')) as PDFNumber | undefined)?.asNumber() ?? 0;
  // Version 4 can use RC4 inside crypt filters; only its AES form is re-encrypted the same way.
  if (V === 4) {
    const cfm = (enc.lookup(PDFName.of('CF')) as PDFDict | undefined)?.lookup(PDFName.of('StdCF'), PDFDict)?.get(PDFName.of('CFM'));
    if (cfm !== PDFName.of('AESV2')) return 'unsupported';
  }
  if (![1, 2, 4, 5].includes(V)) return 'unsupported';
  const ids = ctx.lookup(ctx.trailerInfo.ID);
  const first = ids instanceof PDFArray ? ids.lookup(0) : undefined;
  if (!(first instanceof PDFHexString || first instanceof PDFString)) return 'unsupported';
  const id = first.asBytes();
  const factory: any = new (CipherTransformFactory as any)(enc, id, password);
  const key: Uint8Array | undefined = factory.encryptionKey;
  if (!key) return 'unsupported';
  const keyBits = V === 5 ? 256 : (enc.lookup(PDFName.of('Length')) as PDFNumber | undefined)?.asNumber() ?? 40;
  const entries = literal(enc, ctx) as Record<string, any>;
  entries.V = V;
  return { entries, V, keyBits, id, key };
}

/** Plain literal copy of a direct PDF object (references followed), for use in another document. */
function literal(o: PDFObject | undefined, ctx: PDFContext): any {
  if (o instanceof PDFRef) return literal(ctx.lookup(o), ctx);
  if (o instanceof PDFDict) {
    const out: Record<string, any> = {};
    for (const [k, v] of o.entries()) out[k.decodeText()] = literal(v, ctx);
    return out;
  }
  if (o instanceof PDFArray) return o.asArray().map(v => literal(v, ctx));
  if (o instanceof PDFNumber) return o.asNumber();
  if (o instanceof PDFName) return o.decodeText();
  return o; // strings, booleans: kept as PDF objects
}

/**
 * Locks `doc` again with `lock` before it is saved: the same /Encrypt dictionary and file key.
 * Call it last, right before doc.save().
 */
export async function applyLock(doc: PDFDocument, lock: Lock) {
  await doc.flush();
  // A PDFSecurity made with a throwaway password, then given the file's own dictionary and key.
  const sec: any = PDFSecurity.create(doc.context, { userPassword: 'x', algorithm: 'AES-256' });
  sec.id = lock.id;
  sec.encryptionKey = lock.key;
  sec.keyBits = lock.keyBits;
  sec.encryption = lock.entries;
  // Keep the file's own header version; the lock is the same one it already had.
  sec.profile = { V: lock.V, minimumVersion: [1, 0] };
  sec.encrypt();
  encryptStrings(doc, sec);
  doc.context.security = sec;
}

/** Encrypts every string in every object except the /Encrypt dictionary (streams are done by pdf-lib). */
function encryptStrings(doc: PDFDocument, sec: { getEncryptFn(obj: number, gen: number): (b: Uint8Array) => Uint8Array }) {
  const ctx = doc.context;
  const skip = ctx.trailerInfo.Encrypt;
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (skip instanceof PDFRef && ref === skip) continue;
    const fn = sec.getEncryptFn(ref.objectNumber, ref.generationNumber);
    const enc = (s: PDFString | PDFHexString) => PDFHexString.fromBytes(fn(s.asBytes()));
    const walk = (o: PDFObject) => {
      if (o instanceof PDFDict) {
        // A signature's /Contents is never encrypted.
        const sig = o.get(PDFName.of('Type')) === PDFName.of('Sig');
        for (const [k, v] of o.entries()) {
          if (v instanceof PDFString || v instanceof PDFHexString) {
            if (!(sig && k === PDFName.of('Contents'))) o.set(k, enc(v));
          } else walk(v);
        }
      } else if (o instanceof PDFArray) {
        for (let i = 0; i < o.size(); i++) {
          const v = o.get(i);
          if (v instanceof PDFString || v instanceof PDFHexString) o.set(i, enc(v));
          else walk(v);
        }
      }
    };
    walk(obj instanceof PDFStream ? obj.dict : obj);
  }
}
