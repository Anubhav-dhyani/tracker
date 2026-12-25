import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';
import { AuthKey } from './models.js';

// MongoDB-backed replacement for Baileys' useMultiFileAuthState.
// Render's free tier has no persistent disk, so a file-based session would be
// wiped on every restart and you'd have to re-pair WhatsApp each time.

// Sender IDs that currently have saved credentials. Kept in memory because the
// WhatsApp code checks this synchronously; loaded once at startup.
const sendersWithCreds = new Set();

function docId(senderId, type, id) {
  return `${senderId}|${type}|${id}`;
}

function serialize(value) {
  return JSON.stringify(value, BufferJSON.replacer);
}

function deserialize(raw) {
  return JSON.parse(raw, BufferJSON.reviver);
}

export async function loadSavedSessionIndex() {
  const ids = await AuthKey.distinct('senderId', { type: 'creds' });
  sendersWithCreds.clear();
  for (const id of ids) sendersWithCreds.add(id);
}

export function hasSavedSession(senderId) {
  return sendersWithCreds.has(senderId);
}

export async function clearAuthState(senderId) {
  sendersWithCreds.delete(senderId);
  await AuthKey.deleteMany({ senderId });
}

export async function useMongoAuthState(senderId) {
  const readData = async (type, id) => {
    const doc = await AuthKey.findById(docId(senderId, type, id)).lean();
    return doc ? deserialize(doc.value) : null;
  };

  const writeData = async (type, id, value) => {
    await AuthKey.updateOne(
      { _id: docId(senderId, type, id) },
      { $set: { senderId, type, keyId: String(id), value: serialize(value) } },
      { upsert: true }
    );
  };

  const removeData = async (type, id) => {
    await AuthKey.deleteOne({ _id: docId(senderId, type, id) });
  };

  const fixValue = (type, value) => {
    if (type === 'app-state-sync-key' && value) {
      return proto.Message.AppStateSyncKeyData.fromObject(value);
    }
    return value;
  };

  const creds = (await readData('creds', 'creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          if (!ids.length) return data;
          const docs = await AuthKey.find({ _id: { $in: ids.map((id) => docId(senderId, type, id)) } }).lean();
          for (const doc of docs) {
            const value = fixValue(type, deserialize(doc.value));
            if (value !== null && value !== undefined) data[doc.keyId] = value;
          }
          return data;
        },
        set: async (data) => {
          const ops = [];
          for (const type in data) {
            for (const id in data[type]) {
              const value = data[type][id];
              const _id = docId(senderId, type, id);
              if (value) {
                ops.push({
                  updateOne: {
                    filter: { _id },
                    update: { $set: { senderId, type, keyId: String(id), value: serialize(value) } },
                    upsert: true,
                  },
                });
              } else {
                ops.push({ deleteOne: { filter: { _id } } });
              }
            }
          }
          if (ops.length) await AuthKey.bulkWrite(ops, { ordered: true });
        },
        clear: async () => {
          await AuthKey.deleteMany({ senderId, type: { $ne: 'creds' } });
        },
        list: async function* (type) {
          const cursor = AuthKey.find({ senderId, type }).lean().cursor();
          for await (const doc of cursor) {
            const value = fixValue(type, deserialize(doc.value));
            if (value !== null && value !== undefined) yield [doc.keyId, value];
          }
        },
        listIds: async function* (type) {
          const cursor = AuthKey.find({ senderId, type }, { keyId: 1 }).lean().cursor();
          for await (const doc of cursor) yield doc.keyId;
        },
      },
    },
    saveCreds: async () => {
      await writeData('creds', 'creds', creds);
      sendersWithCreds.add(senderId);
    },
    removeCreds: async () => {
      await removeData('creds', 'creds');
      sendersWithCreds.delete(senderId);
    },
  };
}
