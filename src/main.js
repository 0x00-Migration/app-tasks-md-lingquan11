/// <reference types="@acde/api/app" />
import { fs } from 'acde:fs'

const BOARD_FILE = 'boards.json'
const boardEl = document.querySelector('#board')
const filterEl = document.querySelector('#tag-filter')
const statusEl = document.querySelector('#status')
const columnDialog = document.querySelector('#column-dialog')
const cardDialog = document.querySelector('#card-dialog')
const columnForm = document.querySelector('#column-form')
const cardForm = document.querySelector('#card-form')
const columnNameEl = document.querySelector('#column-name')
const cardTitleEl = document.querySelector('#card-title')
const cardBodyEl = document.querySelector('#card-body')
const cardTagsEl = document.querySelector('#card-tags')

let state = { columns: [] }
let editingColumnId = null
let editingCardId = null
let cardColumnId = null
let draggedCard = null

const id = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const slug = (value) => value.trim().toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'column'
const safeFile = (value) => `${slug(value)}-${value.slice(-8)}.md`
const notify = (message) => { statusEl.textContent = message; statusEl.classList.add('show'); clearTimeout(notify.timer); notify.timer = setTimeout(() => statusEl.classList.remove('show'), 1800) }

async function readBoardFile() {
  try { return JSON.parse((await fs.readText('private', BOARD_FILE)).text) } catch (error) { if (error.code !== 'ENOENT') throw error; return null }
}
async function loadState() {
  const saved = await readBoardFile()
  if (saved?.columns) { state = saved; return }
  const entries = (await fs.list('private', '')).entries.filter((entry) => entry.kind === 'directory')
  state.columns = []
  for (const entry of entries) {
    const cards = []
    const files = (await fs.list('private', entry.name)).entries.filter((item) => item.kind === 'file' && item.name.endsWith('.md'))
    for (const file of files) {
      try { cards.push(parseCard((await fs.readText('private', `${entry.name}/${file.name}`)).text, file.name)) } catch { /* ignore malformed legacy files */ }
    }
    state.columns.push({ id: id(), name: entry.name, folder: entry.name, cards })
  }
  await saveState()
}
async function saveState() { await fs.writeFile('private', BOARD_FILE, JSON.stringify(state, null, 2), { mkdirs: true }) }
function serializeCard(card) { return `---\nid: ${card.id}\ntitle: ${card.title.replaceAll('\n', ' ')}\ntags: ${card.tags.join(', ')}\n---\n\n${card.body}\n` }
function parseCard(text, filename) {
  const match = text.match(/^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/)
  const meta = {}
  for (const line of (match?.[1] ?? '').split('\n')) { const index = line.indexOf(':'); if (index > 0) meta[line.slice(0, index)] = line.slice(index + 1).trim() }
  return { id: meta.id || id(), title: meta.title || filename.replace(/\.md$/, ''), tags: meta.tags ? meta.tags.split(',').map((tag) => tag.trim()).filter(Boolean) : [], body: match?.[2]?.trimEnd() ?? text }
}
async function writeCard(column, card) { card.file = card.file || safeFile(card.title + card.id); await fs.writeFile('private', `${column.folder}/${card.file}`, serializeCard(card), { mkdirs: true }) }
async function removeCardFile(column, card) { if (card.file) { try { await fs.delete('private', `${column.folder}/${card.file}`) } catch (error) { if (error.code !== 'ENOENT') throw error } } }
function allTags() { return [...new Set(state.columns.flatMap((column) => column.cards.flatMap((card) => card.tags)))].sort((a, b) => a.localeCompare(b)) }
function renderFilter() { const current = filterEl.value; filterEl.innerHTML = '<option value="">全部标签</option>' + allTags().map((tag) => `<option value="${escapeHtml(tag)}">${escapeHtml(tag)}</option>`).join(''); filterEl.value = allTags().includes(current) ? current : '' }
function escapeHtml(value) { return value.replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char])) }
function render() {
  renderFilter(); const selectedTag = filterEl.value; boardEl.innerHTML = ''
  for (const column of state.columns) {
    const el = document.createElement('article'); el.className = 'column'; el.dataset.columnId = column.id
    const visible = column.cards.filter((card) => !selectedTag || card.tags.includes(selectedTag))
    el.innerHTML = `<div class="column-head"><div class="column-title" title="${escapeHtml(column.name)}">${escapeHtml(column.name)} <span class="muted">${visible.length}</span></div><div class="column-actions"><button class="icon rename-column" title="重命名列">✎</button><button class="icon delete-column" title="删除列">×</button></div></div><div class="cards"></div><button class="add-card">＋ 新建卡片</button>`
    const cardsEl = el.querySelector('.cards')
    if (!visible.length) cardsEl.innerHTML = '<div class="empty">暂无卡片</div>'
    for (const card of visible) cardsEl.appendChild(renderCard(card, column))
    el.addEventListener('dragover', (event) => { event.preventDefault(); el.classList.add('drag-over') })
    el.addEventListener('dragleave', () => el.classList.remove('drag-over'))
    el.addEventListener('drop', async (event) => { event.preventDefault(); el.classList.remove('drag-over'); if (draggedCard) await moveCard(draggedCard.cardId, draggedCard.columnId, column.id) })
    el.querySelector('.add-card').addEventListener('click', () => openCardDialog(column.id))
    el.querySelector('.rename-column').addEventListener('click', () => openColumnDialog(column))
    el.querySelector('.delete-column').addEventListener('click', () => deleteColumn(column))
    boardEl.appendChild(el)
  }
  const add = document.createElement('button'); add.className = 'add-column'; add.textContent = '＋ 新建看板列'; add.addEventListener('click', () => openColumnDialog()); boardEl.appendChild(add)
}
function renderCard(card, column) {
  const el = document.createElement('article'); el.className = 'card'; el.draggable = true; el.dataset.cardId = card.id
  el.innerHTML = `<div class="card-title">${escapeHtml(card.title)}</div>${card.body ? `<div class="card-body">${escapeHtml(card.body)}</div>` : ''}<div class="tags">${card.tags.map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('')}</div><div class="card-footer"><span class="muted">${escapeHtml(column.name)}</span><div class="card-buttons"><button class="icon edit-card" title="编辑卡片">✎</button><button class="icon delete-card" title="删除卡片">×</button></div></div>`
  el.addEventListener('dragstart', () => { draggedCard = { cardId: card.id, columnId: column.id } })
  el.addEventListener('dragend', () => { draggedCard = null })
  el.querySelector('.edit-card').addEventListener('click', () => openCardDialog(column.id, card))
  el.querySelector('.delete-card').addEventListener('click', () => deleteCard(column, card))
  return el
}
function openColumnDialog(column) { editingColumnId = column?.id ?? null; document.querySelector('#column-dialog-title').textContent = column ? '重命名看板列' : '新建看板列'; columnNameEl.value = column?.name ?? ''; columnDialog.showModal(); columnNameEl.focus() }
function openCardDialog(columnId, card) { cardColumnId = columnId; editingCardId = card?.id ?? null; document.querySelector('#card-dialog-title').textContent = card ? '编辑卡片' : '新建卡片'; cardTitleEl.value = card?.title ?? ''; cardBodyEl.value = card?.body ?? ''; cardTagsEl.value = card?.tags?.join(', ') ?? ''; cardDialog.showModal(); cardTitleEl.focus() }
columnForm.addEventListener('submit', async (event) => { event.preventDefault(); const name = columnNameEl.value.trim(); if (!name) return; if (editingColumnId) { const column = state.columns.find((item) => item.id === editingColumnId); const oldFolder = column.folder; column.name = name; column.folder = `${slug(name)}-${column.id.slice(-8)}`; if (oldFolder !== column.folder) await fs.rename('private', oldFolder, column.folder) } else { const column = { id: id(), name, folder: `${slug(name)}-${id().slice(-8)}`, cards: [] }; await fs.mkdir('private', column.folder, { recursive: true }); state.columns.push(column) } await saveState(); columnDialog.close(); render(); notify('看板列已保存') })
cardForm.addEventListener('submit', async (event) => { event.preventDefault(); const column = state.columns.find((item) => item.id === cardColumnId); if (!column) return; const values = { title: cardTitleEl.value.trim(), body: cardBodyEl.value.trim(), tags: cardTagsEl.value.split(',').map((tag) => tag.trim()).filter(Boolean) }; let card = column.cards.find((item) => item.id === editingCardId); if (card) { Object.assign(card, values) } else { card = { id: id(), ...values }; column.cards.push(card) } await writeCard(column, card); await saveState(); cardDialog.close(); render(); notify('卡片已保存') })
async function deleteColumn(column) { if (!confirm(`删除“${column.name}”及其中的所有卡片？`)) return; for (const card of column.cards) await removeCardFile(column, card); try { await fs.delete('private', column.folder) } catch (error) { if (error.code !== 'ENOENT') throw error } state.columns = state.columns.filter((item) => item.id !== column.id); await saveState(); render(); notify('看板列已删除') }
async function deleteCard(column, card) { if (!confirm(`删除卡片“${card.title}”？`)) return; await removeCardFile(column, card); column.cards = column.cards.filter((item) => item.id !== card.id); await saveState(); render(); notify('卡片已删除') }
async function moveCard(cardId, fromId, toId) { if (fromId === toId) return; const from = state.columns.find((column) => column.id === fromId); const to = state.columns.find((column) => column.id === toId); const card = from.cards.find((item) => item.id === cardId); if (!card) return; await removeCardFile(from, card); from.cards = from.cards.filter((item) => item.id !== cardId); to.cards.push(card); await writeCard(to, card); await saveState(); render(); notify(`已移动到“${to.name}”`) }
filterEl.addEventListener('change', render)
document.querySelector('#new-column').addEventListener('click', () => openColumnDialog())
await loadState(); render()
