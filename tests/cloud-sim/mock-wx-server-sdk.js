'use strict';

/**
 * 按微信云开发文档型数据库语义做的本地模拟：
 * - doc.get 不存在则 reject
 * - where 仅支持字段等值 AND
 * - 事务全局串行 + 文档版本冲突
 * - 每条读写注入延迟，用来估算 60s 超时是否够
 */

const crypto = require('crypto');

function id() {
  return crypto.randomBytes(8).toString('hex');
}

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function matchWhere(doc, where) {
  if (!where || Object.keys(where).length === 0) return true;
  return Object.keys(where).every((k) => doc[k] === where[k]);
}

class Command {
  constructor() {
    this.inc = (n) => ({ __op: 'inc', n });
  }
}

function applyUpdate(doc, patch) {
  const next = Object.assign({}, doc);
  Object.keys(patch || {}).forEach((k) => {
    const v = patch[k];
    if (v && v.__op === 'inc') next[k] = (Number(next[k]) || 0) + v.n;
    else next[k] = v;
  });
  return next;
}

class MockCloud {
  constructor(opts) {
    this.latencyMs = opts.latencyMs == null ? 18 : opts.latencyMs;
    this.timeoutMs = opts.timeoutMs || 60000;
    this.memoryMb = opts.memoryMb || 256;
    this.maxConcurrentTx = opts.maxConcurrentTx || 50;
    this.openid = opts.openid || 'oTEACHER';
    this.stats = {
      reads: 0,
      writes: 0,
      tx: 0,
      txConflict: 0,
      uploads: 0,
      maxInflight: 0,
      startedAt: Date.now()
    };
    this.inflight = 0;
    this.files = new Map();
    this.reset();
    this._txQueue = Promise.resolve();
    this._txActive = 0;
  }

  reset() {
    this.store = {};
    this.versions = {};
    ['meta', 'users', 'classes', 'activities', 'terms', 'board_elements', 'export_files'].forEach((name) => {
      this.store[name] = new Map();
      this.versions[name] = new Map();
    });
  }

  setOpenid(openid) {
    this.openid = openid;
  }

  async delay() {
    this.inflight += 1;
    if (this.inflight > this.stats.maxInflight) this.stats.maxInflight = this.inflight;
    if (this.latencyMs > 0) await new Promise((r) => setTimeout(r, this.latencyMs));
    this.inflight -= 1;
  }

  init() {}

  getWXContext() {
    return { OPENID: this.openid, APPID: 'wx-test', UNIONID: '' };
  }

  database() {
    const cloud = this;
    const command = new Command();
    return {
      command,
      collection(name) {
        if (!cloud.store[name]) {
          cloud.store[name] = new Map();
          cloud.versions[name] = new Map();
        }
        return new Collection(cloud, name);
      },
      runTransaction(fn) {
        return cloud.runTransaction(fn);
      }
    };
  }

  async runTransaction(fn) {
    this.stats.tx += 1;
    const snapVer = {};
    Object.keys(this.versions).forEach((col) => {
      snapVer[col] = new Map(this.versions[col]);
    });
    const trx = new Transaction(this, snapVer);
    const result = await fn(trx);
    this._txQueue = this._txQueue.catch(() => {}).then(() => {
      try {
        trx.commit();
      } catch (err) {
        if (err.code === 'DATABASE_TRANSACTION_CONFLICT') this.stats.txConflict += 1;
        throw err;
      }
    });
    await this._txQueue;
    return result;
  }

  async uploadFile({ cloudPath, fileContent }) {
    await this.delay();
    this.stats.uploads += 1;
    const fileID = `cloud://mock/${cloudPath}`;
    this.files.set(fileID, Buffer.from(fileContent));
    return { fileID };
  }

  async downloadFile({ fileID }) {
    await this.delay();
    this.stats.reads += 1;
    const buf = this.files.get(fileID);
    if (!buf) throw new Error('file not found');
    return { fileContent: buf };
  }

  async getTempFileURL({ fileList }) {
    await this.delay();
    return {
      fileList: (fileList || []).map((id) => ({
        fileID: id,
        tempFileURL: `https://mock.local/${id}`,
        status: 0
      }))
    };
  }
}

class Query {
  constructor(cloud, name, where) {
    this.cloud = cloud;
    this.name = name;
    this._where = where || {};
    this._order = null;
    this._limit = 100;
  }
  orderBy(field, dir) {
    this._order = { field, dir: dir || 'asc' };
    return this;
  }
  limit(n) {
    this._limit = n;
    return this;
  }
  async get() {
    await this.cloud.delay();
    this.cloud.stats.reads += 1;
    let rows = [];
    this.cloud.store[this.name].forEach((doc, _id) => {
      const d = Object.assign({ _id }, doc);
      if (matchWhere(d, this._where)) rows.push(d);
    });
    if (this._order) {
      const { field, dir } = this._order;
      rows.sort((a, b) => {
        if (a[field] === b[field]) return 0;
        const cmp = a[field] > b[field] ? 1 : -1;
        return dir === 'desc' ? -cmp : cmp;
      });
    }
    rows = rows.slice(0, this._limit);
    return { data: rows };
  }
  async count() {
    await this.cloud.delay();
    this.cloud.stats.reads += 1;
    let total = 0;
    this.cloud.store[this.name].forEach((doc, _id) => {
      if (matchWhere(Object.assign({ _id }, doc), this._where)) total += 1;
    });
    return { total };
  }
}

class Collection {
  constructor(cloud, name) {
    this.cloud = cloud;
    this.name = name;
  }
  doc(docId) {
    const cloud = this.cloud;
    const name = this.name;
    return {
          async get() {
            await cloud.delay();
            cloud.stats.reads += 1;
            if (!cloud.store[name].has(docId)) {
              const err = new Error(`document ${name}/${docId} not exist`);
              err.code = 'DOCUMENT_NOT_EXIST';
              throw err;
            }
            return { data: Object.assign({ _id: docId }, clone(cloud.store[name].get(docId))) };
          },
          async getOrNull() {
            try {
              return await this.get();
            } catch (e) {
              return { data: null };
            }
          },
      async set({ data }) {
        await cloud.delay();
        cloud.stats.writes += 1;
        const body = clone(data);
        delete body._id;
        cloud.store[name].set(docId, body);
        cloud.versions[name].set(docId, (cloud.versions[name].get(docId) || 0) + 1);
        return { _id: docId };
      },
      async update({ data }) {
        await cloud.delay();
        cloud.stats.writes += 1;
        if (!cloud.store[name].has(docId)) {
          const err = new Error('not exist');
          err.code = 'DOCUMENT_NOT_EXIST';
          throw err;
        }
        const next = applyUpdate(cloud.store[name].get(docId), data);
        delete next._id;
        cloud.store[name].set(docId, next);
        cloud.versions[name].set(docId, (cloud.versions[name].get(docId) || 0) + 1);
        return { updated: 1 };
      },
      async remove() {
        await cloud.delay();
        cloud.stats.writes += 1;
        cloud.store[name].delete(docId);
        cloud.versions[name].set(docId, (cloud.versions[name].get(docId) || 0) + 1);
        return { deleted: 1 };
      }
    };
  }
  where(w) {
    return new Query(this.cloud, this.name, w);
  }
  orderBy(field, dir) {
    return new Query(this.cloud, this.name, {}).orderBy(field, dir);
  }
  limit(n) {
    return new Query(this.cloud, this.name, {}).limit(n);
  }
  async add({ data }) {
    await this.cloud.delay();
    this.cloud.stats.writes += 1;
    const _id = id();
    const body = clone(data);
    delete body._id;
    this.cloud.store[this.name].set(_id, body);
    this.cloud.versions[this.name].set(_id, 1);
    return { _id };
  }
  async get() {
    return new Query(this.cloud, this.name, {}).get();
  }
}

class Transaction {
  constructor(cloud, snapVer) {
    this.cloud = cloud;
    this.snapVer = snapVer;
    this.ops = [];
  }
  collection(name) {
    const trx = this;
    const cloud = this.cloud;
    return {
      doc(docId) {
        return {
          async get() {
            await cloud.delay();
            cloud.stats.reads += 1;
            const doc = cloud.store[name].get(docId);
            if (!doc) return { data: null };
            return { data: Object.assign({ _id: docId }, clone(doc)) };
          },
          async set({ data }) {
            trx.ops.push({ kind: 'set', name, docId, data: clone(data) });
          },
          async update({ data }) {
            trx.ops.push({ kind: 'update', name, docId, data: clone(data) });
          }
        };
      },
      where(w) {
        return {
          limit(n) {
            return {
              async get() {
                await cloud.delay();
                cloud.stats.reads += 1;
                const rows = [];
                cloud.store[name].forEach((doc, _id) => {
                  const d = Object.assign({ _id }, doc);
                  if (matchWhere(d, w)) rows.push(d);
                });
                return { data: rows.slice(0, n) };
              }
            };
          }
        };
      }
    };
  }
  commit() {
    this.ops.forEach((op) => {
      const cur = this.cloud.versions[op.name].get(op.docId) || 0;
      const seen = this.snapVer[op.name].get(op.docId) || 0;
      if (cur !== seen) {
        const err = new Error('transaction conflict');
        err.code = 'DATABASE_TRANSACTION_CONFLICT';
        throw err;
      }
      if (op.kind === 'set') {
        const body = clone(op.data);
        delete body._id;
        this.cloud.store[op.name].set(op.docId, body);
      } else if (op.kind === 'update') {
        const prev = this.cloud.store[op.name].get(op.docId);
        if (!prev) throw Object.assign(new Error('missing'), { code: 'DOCUMENT_NOT_EXIST' });
        this.cloud.store[op.name].set(op.docId, applyUpdate(prev, op.data));
      }
      this.cloud.versions[op.name].set(op.docId, cur + 1);
      this.cloud.stats.writes += 1;
    });
  }
}

const instance = new MockCloud({ latencyMs: 18, timeoutMs: 60000 });

function reset(opts) {
  if (opts) {
    if (opts.latencyMs != null) instance.latencyMs = opts.latencyMs;
    if (opts.openid) instance.openid = opts.openid;
  }
  instance.reset();
  instance.stats = {
    reads: 0,
    writes: 0,
    tx: 0,
    txConflict: 0,
    uploads: 0,
    maxInflight: 0,
    startedAt: Date.now()
  };
  instance._txQueue = Promise.resolve();
}

module.exports = instance;
module.exports.default = instance;
module.exports.__reset = reset;
module.exports.__instance = instance;
