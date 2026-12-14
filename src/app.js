const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const swaggerUi = require('swagger-ui-express');
const { db, nextId, resetDb } = require('./storage/db');
const auth = require('./middlewares/auth');
const { SECRET } = require('./middlewares/auth');
const rateMiddleware = require('./middlewares/requestRate');
const errors = require('./middlewares/errors');
const { applyProfile } = require('./utils/performance');

const app = express();
app.use(express.json());
app.use(rateMiddleware);

const publicUser = u => ({ id: u.id, name: u.name, email: u.email });
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const num = (v, fallback) => Number.isFinite(Number(v)) ? Number(v) : fallback;

async function seed() {
  resetDb();
  const names = ['Electronics','Computers','Smartphones','Gaming','Books','Home','Sports','Audio','Kitchen','Fashion'];
  for (let i = 0; i < 50; i++)
    db.categories.push({ id: nextId('category'), name: i < names.length ? names[i] : `${names[i % names.length]} ${Math.floor(i / 10) + 1}` });
  const adminHash = await bcrypt.hash('123456', 4);
  db.users.push({ id: nextId('user'), name: 'Admin', email: 'admin@ecommerce.local', password: adminHash });
  for (let i = 1; i < 100; i++)
    db.users.push({ id: nextId('user'), name: `Cliente ${i}`, email: `cliente${i}@ecommerce.local`, password: adminHash });
  const productNames = ['Notebook Pro 15','Smartphone X','Headphone Wireless','Gaming Keyboard','Monitor 27','Livro JavaScript','Cadeira Ergonomica','Camera Digital','Smart TV 55','Running Shoes'];
  for (let i = 0; i < 5000; i++) {
    const categoryId = (i % 50) + 1;
    db.products.push({ id: nextId('product'), name: `${productNames[i % 10]} ${Math.floor(i / 10) + 1}`, description: `Produto de qualidade da categoria ${db.categories[categoryId - 1].name}`, categoryId, price: Number((49.9 + (i % 150) * 37.43).toFixed(2)), stock: 20 + (i % 200), createdAt: new Date(Date.now() - i * 60000).toISOString() });
  }
  db.carts.set(2, []); db.carts.set(3, []);
  db.orders.push({ id: nextId('order'), userId: 2, items: [{ productId: 1, name: db.products[0].name, quantity: 1, unitPrice: db.products[0].price }], total: db.products[0].price, status: 'DELIVERED', createdAt: new Date().toISOString() });
}

// Status
app.get('/status', (req, res) => res.json({ status: 'ok', execution: 'local', timestamp: new Date().toISOString() }));

// Auth
app.post('/auth/register', async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password || password.length < 6)
    return res.status(400).json({ error: 'name, email e senha com pelo menos 6 caracteres são obrigatórios' });
  if (db.users.some(u => u.email.toLowerCase() === String(email).toLowerCase()))
    return res.status(409).json({ error: 'E-mail já cadastrado' });
  const user = { id: nextId('user'), name, email: String(email).toLowerCase(), password: await bcrypt.hash(password, 8) };
  db.users.push(user);
  res.status(201).json({ user: publicUser(user) });
});
app.post('/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  const user = db.users.find(u => u.email === String(email || '').toLowerCase());
  if (!user || !await bcrypt.compare(password || '', user.password))
    return res.status(401).json({ error: 'Credenciais inválidas' });
  res.json({ token: jwt.sign({ userId: user.id }, SECRET, { expiresIn: '8h' }), user: publicUser(user) });
});
app.get('/auth/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

// Categories
app.get('/categories', (req, res) => res.json({ items: db.categories }));
app.post('/categories', auth, (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'name é obrigatório' });
  const category = { id: nextId('category'), name };
  db.categories.push(category);
  res.status(201).json(category);
});
app.get('/categories/:id', (req, res) => {
  const c = db.categories.find(x => x.id === Number(req.params.id));
  return c ? res.json(c) : res.status(404).json({ error: 'Categoria não encontrada' });
});

// Products helpers
function filterProducts(query) {
  let items = db.products;
  if (query.category) {
    const c = db.categories.find(x => x.name.toLowerCase() === String(query.category).toLowerCase());
    items = c ? items.filter(p => p.categoryId === c.id) : items.filter(p => String(p.categoryId) === query.category);
  }
  if (query.minPrice !== undefined) items = items.filter(p => p.price >= num(query.minPrice, Infinity));
  if (query.maxPrice !== undefined) items = items.filter(p => p.price <= num(query.maxPrice, -Infinity));
  if (query.search || query.q) {
    const term = String(query.search || query.q).toLowerCase();
    items = items.filter(p => `${p.name} ${p.description}`.toLowerCase().includes(term));
  }
  return items;
}
function pageResult(items, query) {
  const page = Math.max(1, Math.floor(num(query.page, 1)));
  const limit = Math.min(100, Math.max(1, Math.floor(num(query.limit, 20))));
  return { items: items.slice((page - 1) * limit, page * limit), page, limit, total: items.length, totalPages: Math.ceil(items.length / limit) };
}

// Products
app.get('/products', async (req, res, next) => {
  try { await applyProfile('gradual-latency'); res.json(pageResult(filterProducts(req.query), req.query)); } catch (e) { next(e); }
});
app.get('/products/:id/stock', (req, res) => {
  const p = db.products.find(x => x.id === Number(req.params.id));
  return p ? res.json({ productId: p.id, stock: p.stock }) : res.status(404).json({ error: 'Produto não encontrado' });
});
app.get('/products/:id', (req, res) => {
  const p = db.products.find(x => x.id === Number(req.params.id));
  return p ? res.json(p) : res.status(404).json({ error: 'Produto não encontrado' });
});
app.post('/products', auth, (req, res) => {
  const { name, description = '', categoryId, price, stock = 0 } = req.body || {};
  if (!name || !Number.isFinite(Number(price)) || Number(price) < 0 || !db.categories.some(c => c.id === Number(categoryId)) || !Number.isInteger(Number(stock)) || Number(stock) < 0)
    return res.status(400).json({ error: 'Dados do produto inválidos' });
  const p = { id: nextId('product'), name, description, categoryId: Number(categoryId), price: Number(price), stock: Number(stock), createdAt: new Date().toISOString() };
  db.products.push(p);
  res.status(201).json(p);
});
app.patch('/products/:id', auth, (req, res) => {
  const p = db.products.find(x => x.id === Number(req.params.id));
  if (!p) return res.status(404).json({ error: 'Produto não encontrado' });
  const { name, description, categoryId, price, stock } = req.body || {};
  if (categoryId !== undefined && !db.categories.some(c => c.id === Number(categoryId))) return res.status(400).json({ error: 'Categoria inválida' });
  if (price !== undefined && (!Number.isFinite(Number(price)) || Number(price) < 0)) return res.status(400).json({ error: 'Preço inválido' });
  if (stock !== undefined && (!Number.isInteger(Number(stock)) || Number(stock) < 0)) return res.status(400).json({ error: 'Estoque inválido' });
  Object.assign(p, { ...(name !== undefined ? { name } : {}), ...(description !== undefined ? { description } : {}), ...(categoryId !== undefined ? { categoryId: Number(categoryId) } : {}), ...(price !== undefined ? { price: Number(price) } : {}), ...(stock !== undefined ? { stock: Number(stock) } : {}) });
  res.json(p);
});
app.delete('/products/:id', auth, (req, res) => {
  const i = db.products.findIndex(p => p.id === Number(req.params.id));
  if (i < 0) return res.status(404).json({ error: 'Produto não encontrado' });
  db.products.splice(i, 1);
  res.status(204).end();
});

// Search
app.get('/search/products', async (req, res, next) => {
  try { await applyProfile('abrupt-latency'); res.json(pageResult(filterProducts(req.query), req.query)); } catch (e) { next(e); }
});

// Cart
app.get('/cart', auth, (req, res) => res.json({ items: db.carts.get(req.user.id) || [] }));
app.post('/cart/items', auth, (req, res) => {
  const product = db.products.find(p => p.id === Number(req.body?.productId));
  const quantity = Number(req.body?.quantity);
  if (!product) return res.status(404).json({ error: 'Produto não encontrado' });
  if (!Number.isInteger(quantity) || quantity < 1) return res.status(400).json({ error: 'quantity deve ser um inteiro positivo' });
  if (product.stock < quantity) return res.status(409).json({ error: 'Estoque insuficiente' });
  const cart = db.carts.get(req.user.id) || [];
  const item = cart.find(x => x.productId === product.id);
  if (item) { if (item.quantity + quantity > product.stock) return res.status(409).json({ error: 'Estoque insuficiente' }); item.quantity += quantity; }
  else cart.push({ productId: product.id, quantity });
  db.carts.set(req.user.id, cart);
  res.status(201).json({ items: cart });
});
app.patch('/cart/items/:productId', auth, (req, res) => {
  const cart = db.carts.get(req.user.id) || [], item = cart.find(x => x.productId === Number(req.params.productId));
  const q = Number(req.body?.quantity), p = db.products.find(x => x.id === Number(req.params.productId));
  if (!item) return res.status(404).json({ error: 'Item não encontrado' });
  if (!Number.isInteger(q) || q < 1) return res.status(400).json({ error: 'quantity deve ser positivo' });
  if (!p || q > p.stock) return res.status(409).json({ error: 'Estoque insuficiente' });
  item.quantity = q;
  res.json({ items: cart });
});
app.delete('/cart/items/:productId', auth, (req, res) => {
  const cart = db.carts.get(req.user.id) || [], i = cart.findIndex(x => x.productId === Number(req.params.productId));
  if (i < 0) return res.status(404).json({ error: 'Item não encontrado' });
  cart.splice(i, 1);
  res.status(204).end();
});
app.delete('/cart', auth, (req, res) => { db.carts.set(req.user.id, []); res.status(204).end(); });

// Orders
app.post('/orders', auth, async (req, res, next) => {
  try {
    await applyProfile('abrupt-errors');
    const cart = db.carts.get(req.user.id) || [];
    if (!cart.length) return res.status(400).json({ error: 'Carrinho vazio' });
    const lines = cart.map(i => ({ item: i, product: db.products.find(p => p.id === i.productId) }));
    if (lines.some(x => !x.product || x.item.quantity > x.product.stock)) return res.status(409).json({ error: 'Estoque insuficiente' });
    const items = lines.map(({ item, product }) => ({ productId: product.id, name: product.name, quantity: item.quantity, unitPrice: product.price }));
    const total = items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
    for (const { item, product } of lines) product.stock -= item.quantity;
    const order = { id: nextId('order'), userId: req.user.id, items, total: Number(total.toFixed(2)), status: 'PENDING', createdAt: new Date().toISOString() };
    db.orders.push(order);
    db.carts.set(req.user.id, []);
    res.status(201).json(order);
  } catch (e) { next(e); }
});
app.get('/orders', auth, async (req, res, next) => {
  try {
    await applyProfile('gradual-errors');
    let items = db.orders.filter(o => o.userId === req.user.id);
    if (req.query.status) items = items.filter(o => o.status === req.query.status);
    res.json({ items });
  } catch (e) { next(e); }
});
app.get('/orders/:id', auth, (req, res) => {
  const o = db.orders.find(x => x.id === Number(req.params.id) && x.userId === req.user.id);
  return o ? res.json(o) : res.status(404).json({ error: 'Pedido não encontrado' });
});
app.patch('/orders/:id/status', auth, (req, res) => {
  const o = db.orders.find(x => x.id === Number(req.params.id) && x.userId === req.user.id);
  const valid = ['PENDING','PAID','PROCESSING','SHIPPED','DELIVERED','CANCELLED'];
  if (!o) return res.status(404).json({ error: 'Pedido não encontrado' });
  if (!valid.includes(req.body?.status)) return res.status(400).json({ error: 'Status inválido' });
  o.status = req.body.status;
  res.json(o);
});

// Users
app.get('/users/me', auth, (req, res) => res.json(publicUser(req.user)));
app.patch('/users/me', auth, async (req, res) => {
  const { name, email, password } = req.body || {};
  if (name !== undefined) { if (!String(name).trim()) return res.status(400).json({ error: 'name inválido' }); req.user.name = String(name).trim(); }
  if (email !== undefined) { const normalized = String(email).toLowerCase(); if (db.users.some(u => u.id !== req.user.id && u.email === normalized)) return res.status(409).json({ error: 'E-mail já cadastrado' }); req.user.email = normalized; }
  if (password !== undefined) { if (String(password).length < 6) return res.status(400).json({ error: 'Senha deve ter ao menos 6 caracteres' }); req.user.password = await bcrypt.hash(password, 8); }
  res.json(publicUser(req.user));
});

// 404 e error handler
app.use((req, res) => res.status(404).json({ error: 'Rota não encontrada' }));
app.use(errors);

module.exports = { app, seed, db };
