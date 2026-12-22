/**
 * Update `root` to match an HTML string while reusing the elements already on the page.
 * Reuse keeps keyboard focus, loaded images and finished animations intact between renders.
 * Siblings are matched by `data-key` or `id`, and otherwise by position.
 */
export function morphHtml(root, html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  morphChildren(root, template.content);
}

function keyOf(node) {
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  return node.getAttribute('data-key') || node.id || null;
}

function canReuse(current, next) {
  if (current.nodeType !== next.nodeType || current.nodeName !== next.nodeName) return false;
  if (keyOf(current) !== keyOf(next)) return false;
  // A reused <img> shows its old picture until the new one loads, so swap it instead.
  if (next.nodeName === 'IMG') return current.getAttribute('src') === next.getAttribute('src');
  return true;
}

function morphNode(current, next) {
  if (current.nodeType !== Node.ELEMENT_NODE) {
    if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
    return;
  }
  for (const { name } of [...current.attributes]) {
    if (!next.hasAttribute(name)) current.removeAttribute(name);
  }
  for (const { name, value } of next.attributes) {
    if (current.getAttribute(name) !== value) current.setAttribute(name, value);
  }
  morphChildren(current, next);
}

function morphChildren(parent, nextParent) {
  const nextNodes = [...nextParent.childNodes];
  const nextKeys = new Set(nextNodes.map(keyOf).filter(Boolean));
  const keyed = new Map();

  for (const node of [...parent.childNodes]) {
    const key = keyOf(node);
    if (!key) continue;
    if (nextKeys.has(key)) keyed.set(key, node);
    else node.remove();
  }

  let cursor = parent.firstChild;
  for (const next of nextNodes) {
    const key = keyOf(next);
    // Unkeyed nodes must not consume a keyed node that is needed further along.
    let candidate = key ? keyed.get(key) : cursor;
    while (!key && candidate && keyOf(candidate)) candidate = candidate.nextSibling;
    // Drop leftover whitespace rather than moving an element past it: a move costs the
    // element its focus and restarts its animations.
    while (key && candidate && cursor !== candidate && cursor?.nodeType === Node.TEXT_NODE) {
      const following = cursor.nextSibling;
      cursor.remove();
      cursor = following;
    }

    if (candidate && canReuse(candidate, next)) {
      if (candidate === cursor) cursor = cursor.nextSibling;
      else parent.insertBefore(candidate, cursor);
      morphNode(candidate, next);
    } else {
      parent.insertBefore(next, cursor);
    }
  }

  while (cursor) {
    const following = cursor.nextSibling;
    cursor.remove();
    cursor = following;
  }
}
