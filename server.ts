import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA_DIR = path.resolve(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Initial Database Structure
interface DatabaseSchema {
  lists: any[];
  products: any[];
  suppliers: any[];
  quotes: any[];
  users: any[];
  catalog: any[];
  dispute_selections: any[];
  sublists: any[];
  sublist_items: any[];
}

const INITIAL_DB: DatabaseSchema = {
  lists: [],
  products: [],
  suppliers: [],
  quotes: [],
  users: [],
  catalog: [],
  dispute_selections: [],
  sublists: [],
  sublist_items: [],
};

// In-Memory Database initialized from file or default
let dbState: DatabaseSchema = { ...INITIAL_DB };

if (fs.existsSync(DB_FILE)) {
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    dbState = { ...INITIAL_DB, ...JSON.parse(raw) };
    if (!Array.isArray(dbState.dispute_selections)) {
      dbState.dispute_selections = [];
    }
    if (!Array.isArray(dbState.sublists)) {
      dbState.sublists = [];
    }
    if (!Array.isArray(dbState.sublist_items)) {
      dbState.sublist_items = [];
    }
  } catch (err) {
    console.warn('Error reading database.json, using defaults:', err);
  }
} else {
  fs.writeFileSync(DB_FILE, JSON.stringify(INITIAL_DB, null, 2), 'utf-8');
}

function persistDb() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(dbState, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to write database.json:', err);
  }
}

function mergeQuoteItems(existingItens: any = {}, incomingItens: any = {}) {
  const merged: any = { ...existingItens };
  for (const [key, val] of Object.entries(incomingItens || {})) {
    const existing = merged[key];
    const incomingVal = val as any;
    if (!existing) {
      merged[key] = incomingVal;
    } else {
      const incomingPrice = Number(incomingVal?.precoUnitario) || 0;
      const existingPrice = Number(existing?.precoUnitario) || 0;
      // Preserve existing valid price if incoming is 0
      const finalPrice = incomingPrice > 0 ? incomingPrice : existingPrice;
      const finalQty =
        Number(incomingVal?.quantidade) > 0
          ? incomingVal.quantidade
          : Number(existing?.quantidade) > 0
          ? existing.quantidade
          : 1;
      const finalMa = (incomingVal?.ma || '').trim() || (existing?.ma || '').trim() || '';
      const finalObs = (incomingVal?.observacao || '').trim() || (existing?.observacao || '').trim() || '';

      merged[key] = {
        ...existing,
        ...incomingVal,
        precoUnitario: finalPrice,
        quantidade: finalQty,
        ma: finalMa,
        observacao: finalObs,
      };
    }
  }
  return merged;
}

app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));

// API Endpoints
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/api/data', (_req: Request, res: Response) => {
  res.json(dbState);
});

// Users management endpoints
app.get('/api/users', (_req: Request, res: Response) => {
  res.json(dbState.users || []);
});

app.post('/api/auth/register-profile', (req: Request, res: Response) => {
  const profile = req.body;
  if (!profile || !profile.id) {
    return res.status(400).json({ error: 'Perfil inválido' });
  }

  const users = dbState.users || [];
  const idx = users.findIndex((u: any) => u.id === profile.id || (u.email && profile.email && u.email.toLowerCase() === profile.email.toLowerCase()));
  if (idx >= 0) {
    users[idx] = { ...users[idx], ...profile };
  } else {
    users.unshift(profile);
  }
  dbState.users = users;
  persistDb();
  res.json({ success: true, profile });
});

// Sync collection updates
app.post('/api/sync', (req: Request, res: Response) => {
  const { collectionName, item, action, id } = req.body;
  if (!collectionName || !(collectionName in dbState)) {
    return res.status(400).json({ error: 'Coleção inválida' });
  }

  const list = dbState[collectionName as keyof DatabaseSchema] as any[];

  if (action === 'delete') {
    dbState[collectionName as keyof DatabaseSchema] = list.filter((x: any) => x.id !== (id || item?.id));
  } else if (item && item.id) {
    const idx = list.findIndex((x: any) => x.id === item.id);
    if (idx >= 0) {
      list[idx] = item;
    } else {
      list.unshift(item);
    }
  }

  persistDb();
  res.json({ success: true, count: dbState[collectionName as keyof DatabaseSchema].length });
});

// Sync batch items to reduce requests (supports upsert with items[] or delete with action='delete' & ids[])
app.post('/api/sync-batch', (req: Request, res: Response) => {
  const { collectionName, items, action, ids } = req.body;
  if (!collectionName || !(collectionName in dbState)) {
    return res.status(400).json({ error: 'Coleção inválida' });
  }

  const list = dbState[collectionName as keyof DatabaseSchema] as any[];

  if (action === 'delete' && Array.isArray(ids)) {
    const idSet = new Set(ids);
    dbState[collectionName as keyof DatabaseSchema] = list.filter((x: any) => !idSet.has(x.id)) as any;
    persistDb();
    return res.json({ success: true, count: ids.length });
  }

  if (!Array.isArray(items)) {
    return res.status(400).json({ error: 'Dados inválidos' });
  }

  const map = new Map(list.map((x: any) => [x.id, x]));
  items.forEach((item: any) => {
    if (item && item.id) map.set(item.id, item);
  });
  dbState[collectionName as keyof DatabaseSchema] = Array.from(map.values()) as any;
  persistDb();
  res.json({ success: true, count: items.length });
});

// Clear cache and reset products endpoint
app.post('/api/clear-cache', (req: Request, res: Response) => {
  const { target } = req.body || {};
  if (target === 'all') {
    dbState.products = [];
    dbState.quotes = [];
    dbState.catalog = [];
  } else {
    // default: clear products and quotes
    dbState.products = [];
    dbState.quotes = [];
  }
  persistDb();
  res.json({
    success: true,
    message: 'Cache e produtos limpos com sucesso.',
    counts: {
      products: dbState.products.length,
      quotes: dbState.quotes.length,
    },
  });
});

function getUniquePendingListProducts(products: any[], listId: string): any[] {
  const listIdLower = String(listId || '').toLowerCase();
  const raw = (products || []).filter(
    (p: any) =>
      p &&
      (p.listaId === listId || p.listaId?.toLowerCase() === listIdLower) &&
      p.status !== 'comprado'
  );
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const unique: any[] = [];
  for (const p of raw) {
    if (!p.id || seenIds.has(p.id)) continue;
    const norm = (p.nome || '').trim().toLowerCase();
    const barcode = (p.codigoBarras || '').trim();
    const key = barcode ? `b_${barcode}` : `n_${norm}`;
    if (seenKeys.has(key)) continue;
    seenIds.add(p.id);
    seenKeys.add(key);
    unique.push(p);
  }
  return unique;
}

// Synchronize active portal data so external links always resolve
app.post('/api/sync-portal-data', (req: Request, res: Response) => {
  const { supplier, list, products, quote, replaceForList } = req.body || {};
  if (supplier && supplier.id) {
    const idx = dbState.suppliers.findIndex((s: any) => s.id === supplier.id || s.id?.toLowerCase() === supplier.id?.toLowerCase());
    if (idx >= 0) dbState.suppliers[idx] = { ...dbState.suppliers[idx], ...supplier };
    else dbState.suppliers.unshift(supplier);
  }
  if (list && list.id) {
    const idx = dbState.lists.findIndex((l: any) => l.id === list.id || l.id?.toLowerCase() === list.id?.toLowerCase());
    if (idx >= 0) dbState.lists[idx] = { ...dbState.lists[idx], ...list };
    else dbState.lists.unshift(list);
  }
  if (products && Array.isArray(products)) {
    if (replaceForList && list?.id) {
      const listIdLower = String(list.id).toLowerCase();
      const existingForList = dbState.products.filter(
        (prod: any) => prod.listaId === list.id || prod.listaId?.toLowerCase() === listIdLower
      );
      const otherListProducts = dbState.products.filter(
        (prod: any) => prod.listaId !== list.id && prod.listaId?.toLowerCase() !== listIdLower
      );
      const purchasedForList = existingForList.filter((prod: any) => prod.status === 'comprado');
      const incomingIds = new Set(products.map((p: any) => p.id));

      const syncedPending = getUniquePendingListProducts(
        products.map((p: any) => {
          const prev = existingForList.find((ep: any) => ep.id === p.id);
          let resolvedFoto = p.fotoUrl || prev?.fotoUrl || '';
          if (!resolvedFoto) {
            const match = dbState.products.find(
              (dp: any) => dp.fotoUrl && dp.nome?.trim().toLowerCase() === p.nome?.trim().toLowerCase()
            );
            if (match?.fotoUrl) resolvedFoto = match.fotoUrl;
          }
          return { ...(prev || {}), ...p, fotoUrl: resolvedFoto, status: p.status || 'pendente' };
        }),
        list.id
      );

      const keptPurchased = purchasedForList.filter((prod: any) => !incomingIds.has(prod.id));
      dbState.products = [...otherListProducts, ...syncedPending, ...keptPurchased];
    } else {
      products.forEach((p: any) => {
        const idx = dbState.products.findIndex((prod: any) => prod.id === p.id);
        if (idx >= 0) {
          const existingFoto = dbState.products[idx].fotoUrl;
          const newFoto = p.fotoUrl || existingFoto;
          dbState.products[idx] = { ...dbState.products[idx], ...p, fotoUrl: newFoto };
        } else {
          let resolvedFoto = p.fotoUrl;
          if (!resolvedFoto) {
            const match = dbState.products.find(
              (dp: any) => dp.fotoUrl && dp.nome?.trim().toLowerCase() === p.nome?.trim().toLowerCase()
            );
            if (match?.fotoUrl) resolvedFoto = match.fotoUrl;
          }
          dbState.products.push({ ...p, fotoUrl: resolvedFoto });
        }
      });
    }
  }
  if (quote && quote.listaId && quote.fornecedorId) {
    const idx = dbState.quotes.findIndex(
      (q: any) =>
        q.id === quote.id ||
        ((q.listaId === quote.listaId || q.listaId?.toLowerCase() === quote.listaId?.toLowerCase()) &&
         (q.fornecedorId === quote.fornecedorId || q.fornecedorId?.toLowerCase() === quote.fornecedorId?.toLowerCase()))
    );
    if (idx >= 0) {
      const existing = dbState.quotes[idx];
      const mergedItens = mergeQuoteItems(existing.itens, quote.itens);
      const hasAnyPrice = Object.values(mergedItens).some((i: any) => Number(i.precoUnitario) > 0);
      const isSupplierFilled = quote.preenchidoPor === 'fornecedor' || existing.preenchidoPor === 'fornecedor';
      dbState.quotes[idx] = {
        ...existing,
        ...quote,
        id: existing.id || quote.id,
        itens: mergedItens,
        status: hasAnyPrice ? 'respondido' : (quote.status || existing.status || 'pendente'),
        preenchidoPor: isSupplierFilled ? 'fornecedor' : (quote.preenchidoPor || existing.preenchidoPor || 'empresa'),
        atualizadoEm: quote.atualizadoEm || new Date().toISOString(),
      };
    } else {
      dbState.quotes.unshift(quote);
    }
  }
  persistDb();
  res.json({
    success: true,
    supplierId: supplier?.id,
    listId: list?.id,
    productsCount: Array.isArray(products) ? products.length : 0,
  });
});

// Portal Quote direct lookup for suppliers
app.get('/api/portal-quote', (req: Request, res: Response) => {
  const supplierId = (req.query.supplierId as string || '').trim();
  const listId = (req.query.listId as string || '').trim();
  const token = (req.query.token as string || '').trim();

  if (!supplierId || !listId) {
    return res.status(400).json({ error: 'supplierId e listId são obrigatórios' });
  }

  // Reload database.json if current state is empty to capture any direct writes
  if (fs.existsSync(DB_FILE) && dbState.suppliers.length === 0) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const diskDb = JSON.parse(raw);
      if (diskDb && Array.isArray(diskDb.suppliers)) {
        dbState = { ...dbState, ...diskDb };
      }
    } catch {}
  }

  let supplier = dbState.suppliers.find(
    (s: any) => s.id === supplierId || s.id?.toLowerCase() === supplierId.toLowerCase()
  );
  if (!supplier && token) {
    supplier = dbState.suppliers.find((s: any) => s.tokenAcesso === token);
  }

  const list = dbState.lists.find(
    (l: any) => l.id === listId || l.id?.toLowerCase() === listId.toLowerCase()
  );
  const products = getUniquePendingListProducts(dbState.products, listId)
    .map((p: any) => {
      if (!p.fotoUrl) {
        const match = dbState.products.find(
          (dp: any) => dp.fotoUrl && dp.nome?.trim().toLowerCase() === p.nome?.trim().toLowerCase()
        );
        if (match?.fotoUrl) return { ...p, fotoUrl: match.fotoUrl };
      }
      return p;
    });
  const quote = dbState.quotes.find(
    (q: any) =>
      (q.listaId === listId || q.listaId?.toLowerCase() === listId.toLowerCase()) &&
      (q.fornecedorId === supplierId || q.fornecedorId?.toLowerCase() === supplierId.toLowerCase())
  ) || null;

  if (!supplier || !list) {
    return res.status(404).json({
      error: 'Cotação não encontrada',
      hasSupplier: !!supplier,
      hasList: !!list,
      allSuppliers: dbState.suppliers.map((s: any) => ({ id: s.id, nome: s.nome })),
      allLists: dbState.lists.map((l: any) => ({ id: l.id, nome: l.nome, fabrica: l.fabrica })),
    });
  }

  res.json({
    supplier,
    list,
    products,
    quote,
  });
});

// Save Quote directly from supplier portal
app.post('/api/save-quote', (req: Request, res: Response) => {
  const quote = req.body;
  if (!quote || !quote.listaId || !quote.fornecedorId) {
    return res.status(400).json({ error: 'Dados da cotação incompletos' });
  }

  const quotes = dbState.quotes;
  const idx = quotes.findIndex(
    (q: any) =>
      q.id === quote.id ||
      ((q.listaId === quote.listaId || q.listaId?.toLowerCase() === quote.listaId?.toLowerCase()) &&
       (q.fornecedorId === quote.fornecedorId || q.fornecedorId?.toLowerCase() === quote.fornecedorId?.toLowerCase()))
  );
  if (idx >= 0) {
    const existing = quotes[idx];
    const mergedItens = mergeQuoteItems(existing.itens, quote.itens);
    const hasAnyPrice = Object.values(mergedItens).some((i: any) => Number(i.precoUnitario) > 0);
    const isSupplierFilled = quote.preenchidoPor === 'fornecedor' || existing.preenchidoPor === 'fornecedor';
    quotes[idx] = {
      ...existing,
      ...quote,
      id: existing.id || quote.id,
      itens: mergedItens,
      status: hasAnyPrice ? 'respondido' : (quote.status || existing.status || 'pendente'),
      preenchidoPor: isSupplierFilled ? 'fornecedor' : (quote.preenchidoPor || existing.preenchidoPor || 'empresa'),
      atualizadoEm: quote.atualizadoEm || new Date().toISOString(),
    };
  } else {
    quotes.unshift(quote);
  }

  persistDb();
  res.json({ success: true, quote: idx >= 0 ? quotes[idx] : quote });
});

function pruneExpiredSublistsFromDb(): boolean {
  const nowMs = Date.now();
  const expiredIds = new Set<string>();
  const keptSublists = (dbState.sublists || []).filter((s: any) => {
    const expMs = s?.expiresAtIso ? new Date(s.expiresAtIso).getTime() : NaN;
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      if (s.id) expiredIds.add(s.id);
      return false;
    }
    return true;
  });
  const keptItems = (dbState.sublist_items || []).filter((it: any) => {
    if (it?.sublistId && expiredIds.has(it.sublistId)) return false;
    const expMs = it?.expiresAtIso ? new Date(it.expiresAtIso).getTime() : NaN;
    if (Number.isFinite(expMs) && expMs <= nowMs) return false;
    return true;
  });
  const changed =
    keptSublists.length !== (dbState.sublists || []).length ||
    keptItems.length !== (dbState.sublist_items || []).length;
  if (changed) {
    dbState.sublists = keptSublists;
    dbState.sublist_items = keptItems;
    persistDb();
  }
  return changed;
}

// Sublists endpoints (isolated from main lists, products, quotes, suppliers and catalog)
app.get('/api/sublists', (req: Request, res: Response) => {
  pruneExpiredSublistsFromDb();
  const parentListId = String(req.query.parentListId || '').trim();
  const list = (dbState.sublists || [])
    .filter((s: any) => (!parentListId ? true : s.parentListId === parentListId))
    .sort((a: any, b: any) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
  res.json({ sublists: list });
});

app.get('/api/sublists/:sublistId/items', (req: Request, res: Response) => {
  pruneExpiredSublistsFromDb();
  const sublistId = String(req.params.sublistId || '').trim();
  const parentListId = String(req.query.parentListId || '').trim();
  const items = (dbState.sublist_items || []).filter(
    (it: any) =>
      it.sublistId === sublistId &&
      (!parentListId || it.parentListId === parentListId)
  );
  res.json({ items });
});

app.post('/api/sublists', (req: Request, res: Response) => {
  const { sublist, items } = req.body || {};
  if (!sublist || !sublist.id || !sublist.parentListId || !sublist.nome) {
    return res.status(400).json({ error: 'Dados da sublista incompletos' });
  }
  pruneExpiredSublistsFromDb();
  const existingIdx = (dbState.sublists || []).findIndex((s: any) => s.id === sublist.id);
  if (existingIdx >= 0) {
    dbState.sublists[existingIdx] = sublist;
  } else {
    dbState.sublists.unshift(sublist);
  }
  if (Array.isArray(items)) {
    const otherItems = (dbState.sublist_items || []).filter((it: any) => it.sublistId !== sublist.id);
    dbState.sublist_items = [...items, ...otherItems];
  }
  persistDb();
  res.json({ success: true, sublistId: sublist.id, itemCount: Array.isArray(items) ? items.length : 0 });
});

app.delete('/api/sublists/:sublistId', (req: Request, res: Response) => {
  const sublistId = String(req.params.sublistId || '').trim();
  if (!sublistId) {
    return res.status(400).json({ error: 'sublistId obrigatório' });
  }
  dbState.sublists = (dbState.sublists || []).filter((s: any) => s.id !== sublistId);
  dbState.sublist_items = (dbState.sublist_items || []).filter((it: any) => it.sublistId !== sublistId);
  persistDb();
  res.json({ success: true });
});

app.post('/api/sublists/:sublistId/items', (req: Request, res: Response) => {
  const sublistId = String(req.params.sublistId || '').trim();
  const { item } = req.body || {};
  if (!sublistId || !item || !item.id || !item.parentListId || !item.nome) {
    return res.status(400).json({ error: 'Dados do item da sublista incompletos' });
  }
  pruneExpiredSublistsFromDb();
  const normalizedItem = { ...item, sublistId };
  const idx = (dbState.sublist_items || []).findIndex(
    (it: any) => it.id === normalizedItem.id && it.sublistId === sublistId
  );
  if (idx >= 0) {
    dbState.sublist_items[idx] = normalizedItem;
  } else {
    dbState.sublist_items.unshift(normalizedItem);
  }
  const newCount = (dbState.sublist_items || []).filter((it: any) => it.sublistId === sublistId).length;
  const subIdx = (dbState.sublists || []).findIndex((s: any) => s.id === sublistId);
  if (subIdx >= 0) {
    dbState.sublists[subIdx] = { ...dbState.sublists[subIdx], itemCount: newCount };
  }
  persistDb();
  res.json({ success: true, item: normalizedItem, itemCount: newCount });
});

app.delete('/api/sublists/:sublistId/items/:itemId', (req: Request, res: Response) => {
  const sublistId = String(req.params.sublistId || '').trim();
  const itemId = String(req.params.itemId || '').trim();
  if (!sublistId || !itemId) {
    return res.status(400).json({ error: 'sublistId e itemId obrigatórios' });
  }
  dbState.sublist_items = (dbState.sublist_items || []).filter(
    (it: any) => !(it.sublistId === sublistId && it.id === itemId)
  );
  const newCount = (dbState.sublist_items || []).filter((it: any) => it.sublistId === sublistId).length;
  const subIdx = (dbState.sublists || []).findIndex((s: any) => s.id === sublistId);
  if (subIdx >= 0) {
    dbState.sublists[subIdx] = { ...dbState.sublists[subIdx], itemCount: newCount };
  }
  persistDb();
  res.json({ success: true, itemCount: newCount });
});

app.delete('/api/sublists/:sublistId/items', (req: Request, res: Response) => {
  const sublistId = String(req.params.sublistId || '').trim();
  if (!sublistId) {
    return res.status(400).json({ error: 'sublistId obrigatório' });
  }
  dbState.sublist_items = (dbState.sublist_items || []).filter((it: any) => it.sublistId !== sublistId);
  const subIdx = (dbState.sublists || []).findIndex((s: any) => s.id === sublistId);
  if (subIdx >= 0) {
    dbState.sublists[subIdx] = { ...dbState.sublists[subIdx], itemCount: 0 };
  }
  persistDb();
  res.json({ success: true, itemCount: 0 });
});

app.post('/api/sublists/:sublistId/items/delete-batch', (req: Request, res: Response) => {
  const sublistId = String(req.params.sublistId || '').trim();
  const rawIds = req.body?.itemIds;
  if (!sublistId || !Array.isArray(rawIds)) {
    return res.status(400).json({ error: 'sublistId e itemIds obrigatórios' });
  }
  const idsToRemove = new Set(rawIds.map((id: any) => String(id || '').trim()).filter(Boolean));
  if (idsToRemove.size === 0) {
    return res.json({ success: true });
  }
  dbState.sublist_items = (dbState.sublist_items || []).filter(
    (it: any) => !(it.sublistId === sublistId && idsToRemove.has(String(it.id)))
  );
  const remainingCount = (dbState.sublist_items || []).filter((it: any) => it.sublistId === sublistId).length;
  const subIdx = (dbState.sublists || []).findIndex((s: any) => s.id === sublistId);
  if (subIdx >= 0) {
    dbState.sublists[subIdx] = { ...dbState.sublists[subIdx], itemCount: remainingCount };
  }
  persistDb();
  res.json({ success: true, itemCount: remainingCount });
});

// Vite or Static files handler
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        watch: {
          ignored: ['**/data/**', '**/database.json', '**/.git/**'],
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://0.0.0.0:${PORT} (mode: ${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Error starting server:', err);
});
