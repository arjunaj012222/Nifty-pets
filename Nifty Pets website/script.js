/* ==========================================================================
   Nifty Pets - script.js
   Loads the pets from pets.xml and pets-for-sale.xml and powers every
   interactive part of the site: the "meet the next one" deck, live filters,
   favourites, the cart drawer and checkout, the adoption and donation forms,
   toasts, the mobile menu and the chatty dog.
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------------------------------------------------------------
     1. Helpers
     --------------------------------------------------------------------- */
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  function readStore(storage, key, fallback) {
    try {
      const value = storage.getItem(key);
      return value ? JSON.parse(value) : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function writeStore(storage, key, value) {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch (error) {
      /* storage is blocked: the site keeps working in memory */
    }
  }

  function escapeHTML(value) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => map[ch]);
  }

  function money(amount) {
    const n = Number(amount) || 0;
    const options = Number.isInteger(n) ? undefined : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    return '$' + n.toLocaleString('en-US', options);
  }

  function debounce(fn, delay = 160) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  }

  function toElement(html) {
    const template = document.createElement('template');
    template.innerHTML = html.trim();
    return template.content.firstElementChild;
  }

  const isVisible = el => Boolean(el && el.isConnected && el.getClientRects().length);
  const capitalise = text => text.charAt(0).toUpperCase() + text.slice(1);
  const firstName = full => full.trim().split(/\s+/)[0] || full;
  const TYPE_LABELS = { dog: 'Dog', cat: 'Cat', rabbit: 'Rabbit' };
  const typeLabel = type => TYPE_LABELS[type] || 'Pet';
  const pageName = () => document.body.dataset.page || '';

  /* ---------------------------------------------------------------------
     2. State (cart + adoptions live in sessionStorage like the original)
     --------------------------------------------------------------------- */
  const state = {
    cart: sanitiseCart(readStore(sessionStorage, 'petCart', [])),
    adopted: readStore(sessionStorage, 'adoptedPets', []).map(String),
    favourites: readStore(localStorage, 'niftyFavourites', []),
    adoptPets: [],
    salePets: [],
    currentPetId: null,
    donationAmount: 0
  };

  function sanitiseCart(items) {
    if (!Array.isArray(items)) return [];
    return items
      .filter(item => item && item.id != null && !Number.isNaN(Number(item.price)))
      .map(item => Object.assign({}, item, { id: String(item.id), price: Number(item.price) }));
  }

  const saveCart = () => writeStore(sessionStorage, 'petCart', state.cart);
  const saveAdopted = () => writeStore(sessionStorage, 'adoptedPets', state.adopted);
  const saveFavourites = () => writeStore(localStorage, 'niftyFavourites', state.favourites);

  /* ---------------------------------------------------------------------
     3. Loading pets from XML
     --------------------------------------------------------------------- */
  const xmlRequests = {};

  function fetchPetsXML(file) {
    if (!xmlRequests[file]) {
      xmlRequests[file] = fetch(file)
        .then(response => {
          if (!response.ok) throw new Error(file + ' returned ' + response.status);
          return response.text();
        })
        .then(text => {
          const xml = new DOMParser().parseFromString(text, 'application/xml');
          if (xml.querySelector('parsererror')) throw new Error(file + ' is not valid XML');
          return $$('pet', xml).map(parsePet);
        });
    }
    return xmlRequests[file];
  }

  function parsePet(node) {
    const read = tag => ((node.querySelector(tag) || {}).textContent || '').trim();
    const price = read('price');
    return {
      id: String(node.getAttribute('id')),
      name: read('name'),
      breed: read('breed'),
      age: read('age'),
      description: read('description'),
      image: read('image'),
      health: read('health'),
      type: (read('type') || 'dog').toLowerCase(),
      price: price ? parseFloat(price.replace(/[^0-9.]/g, '')) : null
    };
  }

  const getAdoptionPets = () => fetchPetsXML('pets.xml').then(pets => (state.adoptPets = pets));
  const getSalePets = () => fetchPetsXML('pets-for-sale.xml').then(pets => (state.salePets = pets));

  function getAgeCategory(ageText) {
    const text = String(ageText || '').toLowerCase();
    if (/(week|month|puppy|kitten)/.test(text)) return 'puppy';
    const match = text.match(/(\d+)\s*year/);
    if (!match) return 'unknown';
    const years = parseInt(match[1], 10);
    if (years <= 3) return 'young';
    if (years <= 7) return 'adult';
    return 'senior';
  }

  const healthItems = health => String(health || '').split(',').map(item => item.trim()).filter(Boolean);

  /* ---------------------------------------------------------------------
     4. Templates
     --------------------------------------------------------------------- */
  function healthList(pet) {
    const items = healthItems(pet.health)
      .map(item => `<li><i class="fa-solid fa-check" aria-hidden="true"></i>${escapeHTML(capitalise(item))}</li>`)
      .join('');
    return `<ul class="health-list" aria-label="Health">${items}</ul>`;
  }

  function favouriteButton(key, name) {
    const saved = state.favourites.includes(key);
    return `<button class="fav-btn" type="button" data-fav="${key}" aria-pressed="${saved}" aria-label="Save ${escapeHTML(name)}"><i class="fa-${saved ? 'solid' : 'regular'} fa-heart" aria-hidden="true"></i></button>`;
  }

  function adoptionCard(pet, index) {
    const adopted = state.adopted.includes(pet.id);
    const name = escapeHTML(pet.name);
    const action = adopted
      ? '<button class="btn btn-outline btn-block" type="button" disabled><i class="fa-solid fa-heart" aria-hidden="true"></i> Adopted</button>'
      : `<button class="btn btn-primary btn-block" type="button" data-adopt="${pet.id}">Adopt ${name}</button>`;
    return `
      <article class="pet-card${adopted ? ' is-adopted' : ''}" style="--i:${index || 0}">
        <div class="pet-media">
          <img src="${escapeHTML(pet.image)}" alt="${name}, ${escapeHTML(pet.breed)}" loading="lazy">
          ${adopted ? '<span class="price-tag price-tag--small status-tag">Adopted</span>' : ''}
          <span class="tag tag--${pet.type}">${typeLabel(pet.type)}</span>
          ${favouriteButton('adopt-' + pet.id, pet.name)}
        </div>
        <div class="pet-body">
          <div class="pet-head">
            <h3 class="pet-name">${name}</h3>
            <span class="pet-age">${escapeHTML(pet.age)}</span>
          </div>
          <p class="pet-breed">${escapeHTML(pet.breed)}</p>
          <p class="pet-desc">${escapeHTML(pet.description)}</p>
          ${healthList(pet)}
          <div class="pet-actions">${action}</div>
        </div>
      </article>`;
  }

  function cartButton(pet) {
    return isInCart(pet.id)
      ? '<button class="btn btn-dark btn-sm btn-grow" type="button" data-open-cart><i class="fa-solid fa-check" aria-hidden="true"></i> In your cart</button>'
      : `<button class="btn btn-primary btn-sm btn-grow" type="button" data-add-cart="${pet.id}"><i class="fa-solid fa-cart-plus" aria-hidden="true"></i> Add to cart</button>`;
  }

  function saleCard(pet, index) {
    const name = escapeHTML(pet.name);
    return `
      <article class="pet-card" style="--i:${index || 0}">
        <div class="pet-media">
          <img src="${escapeHTML(pet.image)}" alt="${name}, ${escapeHTML(pet.breed)}" loading="lazy">
          <span class="price-tag">${money(pet.price)}</span>
          <span class="tag tag--${pet.type}">${typeLabel(pet.type)}</span>
          ${favouriteButton('sale-' + pet.id, pet.name)}
        </div>
        <div class="pet-body">
          <div class="pet-head">
            <h3 class="pet-name">${name}</h3>
            <span class="pet-age">${escapeHTML(pet.age)}</span>
          </div>
          <p class="pet-breed">${escapeHTML(pet.breed)}</p>
          <p class="pet-desc">${escapeHTML(pet.description)}</p>
          ${healthList(pet)}
          <div class="pet-actions">
            <button class="btn btn-outline btn-sm" type="button" data-details="${pet.id}">Details<span class="sr-only"> about ${name}</span></button>
            <span class="cart-slot" data-cart-slot="${pet.id}">${cartButton(pet)}</span>
          </div>
        </div>
      </article>`;
  }

  function errorState(heading) {
    const fromFolder = location.protocol === 'file:';
    const help = fromFolder
      ? 'Browsers block XML files when a page is opened straight from a folder. Open the site through a local server, for example the Live Server extension in VS Code, then refresh.'
      : 'Check your internet connection, then try again.';
    return `
      <div class="state" role="alert">
        <div class="state-icon"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i></div>
        <h3>${heading}</h3>
        <p>${help}</p>
        <button class="btn btn-dark" type="button" data-reload>Try again</button>
      </div>`;
  }

  function emptyState(kind) {
    const noSaved = filters.saved && !hasSaved(kind);
    return `
      <div class="state">
        <div class="state-icon"><i class="fa-${noSaved ? 'regular fa-heart' : 'solid fa-paw'}" aria-hidden="true"></i></div>
        <h3>${noSaved ? 'No saved pets yet' : 'No pets match these filters'}</h3>
        <p>${noSaved
          ? 'Tap the heart on any pet to save it, and it will show up here.'
          : 'Try different filters, or clear them to see every pet.'}</p>
        <button class="btn btn-dark" type="button" data-clear-filters>Clear filters</button>
      </div>`;
  }

  /* ---------------------------------------------------------------------
     5. Cart
     --------------------------------------------------------------------- */
  const isInCart = id => state.cart.some(item => item.id === String(id));
  const itemQty = item => Number(item.quantity) || 1;
  const cartCount = () => state.cart.reduce((sum, item) => sum + itemQty(item), 0);
  const cartTotal = () => state.cart.reduce((sum, item) => sum + item.price * itemQty(item), 0);
  let cartView = 'items';

  function addToCart(id) {
    const pet = state.salePets.find(p => p.id === String(id));
    if (!pet) return;
    if (isInCart(pet.id)) {
      showToast(`${pet.name} is already in your cart.`, 'info', { label: 'View cart', onClick: openCart });
      return;
    }
    state.cart.push({ id: pet.id, name: pet.name, breed: pet.breed, price: pet.price, image: pet.image });
    saveCart();
    updateCartUI();
    bumpCartButton();
    showToast(`${pet.name} added to your cart.`, 'success', { label: 'View cart', onClick: openCart });
  }

  function removeItem(id) {
    const index = state.cart.findIndex(item => item.id === String(id));
    if (index === -1) return;
    const removed = state.cart.splice(index, 1)[0];
    saveCart();
    updateCartUI();
    renderCart('items');
    showToast(`${removed.name} removed from your cart.`, 'info', {
      label: 'Undo',
      onClick: () => {
        if (isInCart(removed.id)) return;
        state.cart.splice(Math.min(index, state.cart.length), 0, removed);
        saveCart();
        updateCartUI();
        renderCart('items');
      }
    });
  }

  function updateCartUI() {
    const count = cartCount();
    $$('[data-cart-count]').forEach(el => (el.textContent = count));
    $$('.cart-btn').forEach(btn => btn.setAttribute('aria-label', `Cart, ${count} ${count === 1 ? 'item' : 'items'}`));

    // keep "Add to cart" buttons in sync, and keep keyboard focus where it was
    const active = document.activeElement;
    const activeSlot = active && active.closest ? active.closest('[data-cart-slot]') : null;
    $$('[data-cart-slot]').forEach(slot => {
      const pet = state.salePets.find(p => p.id === slot.dataset.cartSlot);
      if (pet) slot.innerHTML = cartButton(pet);
    });
    if (activeSlot && activeSlot.isConnected) {
      const button = activeSlot.querySelector('button');
      if (button) button.focus();
    }
  }

  function bumpCartButton() {
    if (reduceMotion) return;
    $$('.cart-btn').forEach(btn => {
      btn.classList.remove('bump');
      void btn.offsetWidth;
      btn.classList.add('bump');
    });
  }

  function openCart() {
    const drawer = $('#cart-drawer');
    if (!drawer) return;
    $$('dialog[open]').forEach(dialog => {
      if (dialog !== drawer) dialog.close();
    });
    renderCart('items');
    openDialog(drawer);
  }

  function renderCart(view) {
    const content = $('#cart-content');
    const title = $('#cart-title');
    if (!content || !title) return;
    cartView = view || cartView;

    if (!state.cart.length) {
      title.textContent = 'Your cart';
      const browse = pageName() === 'shop'
        ? '<button class="btn btn-primary" type="button" data-close>Browse pets</button>'
        : '<a class="btn btn-primary" href="sales.html">Browse the pet store</a>';
      content.innerHTML = `
        <div class="drawer-body drawer-empty">
          <div class="state-icon"><i class="fa-solid fa-bag-shopping" aria-hidden="true"></i></div>
          <h3>Your cart is empty</h3>
          <p>Pets you add from the pet store will show up here.</p>
          ${browse}
        </div>`;
      return;
    }

    if (cartView === 'checkout') {
      renderCheckout(content, title);
      return;
    }

    title.textContent = `Your cart (${cartCount()})`;
    const items = state.cart.map(item => `
      <li>
        <img src="${escapeHTML(item.image)}" alt="">
        <div>
          <h3>${escapeHTML(item.name)}</h3>
          <p>${escapeHTML(item.breed || 'Pet')}${itemQty(item) > 1 ? ', ' + itemQty(item) + ' &times;' : ''}</p>
        </div>
        <div class="cart-item-end">
          <span class="cart-price">${money(item.price * itemQty(item))}</span>
          <button class="remove-btn" type="button" data-remove="${escapeHTML(item.id)}">Remove<span class="sr-only"> ${escapeHTML(item.name)}</span></button>
        </div>
      </li>`).join('');

    content.innerHTML = `
      <div class="drawer-body">
        <ul class="cart-list">${items}</ul>
        <p class="cart-note"><i class="fa-solid fa-paw" aria-hidden="true"></i>Every pet is one of a kind, so each one can only be added once.</p>
      </div>
      <div class="drawer-foot">
        <div class="summary-row summary-row--total"><span>Total</span><span>${money(cartTotal())}</span></div>
        <button class="btn btn-primary btn-block" type="button" data-checkout>Checkout</button>
        <button class="btn btn-outline btn-block" type="button" data-close>Keep shopping</button>
      </div>`;
  }

  function textField(id, label, type, autocomplete) {
    return `
      <div class="field">
        <label for="${id}">${label}<span class="req" aria-hidden="true">*</span></label>
        <input class="input" id="${id}" type="${type}" autocomplete="${autocomplete}" required aria-describedby="${id}-err">
        <p class="field-error" id="${id}-err"></p>
      </div>`;
  }

  function renderCheckout(content, title) {
    title.textContent = 'Checkout';
    const summary = state.cart
      .map(item => `<li><span>${escapeHTML(item.name)}</span><span>${money(item.price * itemQty(item))}</span></li>`)
      .join('');
    content.innerHTML = `
      <form class="drawer-content" id="checkout-form" novalidate>
        <div class="drawer-body">
          <button class="link-btn back-link" type="button" data-back-to-cart><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Back to cart</button>
          <div class="form-grid form-grid--single">
            ${textField('co-name', 'Full name', 'text', 'name')}
            ${textField('co-email', 'Email', 'email', 'email')}
            ${textField('co-phone', 'Phone number', 'tel', 'tel')}
            <div class="field">
              <label for="co-address">Address<span class="req" aria-hidden="true">*</span></label>
              <textarea class="input" id="co-address" rows="3" autocomplete="street-address" required aria-describedby="co-address-err"></textarea>
              <p class="field-error" id="co-address-err"></p>
            </div>
          </div>
          <div class="order-mini">
            <h3>Order summary</h3>
            <ul>${summary}</ul>
          </div>
        </div>
        <div class="drawer-foot">
          <div class="summary-row summary-row--total"><span>Total</span><span>${money(cartTotal())}</span></div>
          <button class="btn btn-primary btn-block" type="submit">Place order</button>
        </div>
      </form>`;
    const form = $('#checkout-form');
    form.addEventListener('submit', processCheckout);
    watchErrors(form);
    $('#co-name').focus();
  }

  async function processCheckout(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const ok = validateFields([
      [$('#co-name'), [rules.required('Enter your full name.')]],
      [$('#co-email'), [rules.required('Enter your email address.'), rules.email()]],
      [$('#co-phone'), [rules.required('Enter your phone number.'), rules.phone()]],
      [$('#co-address'), [rules.required('Enter your address.')]]
    ]);
    if (!ok) return;

    await fakeRequest(form.querySelector('[type="submit"]'));

    const name = $('#co-name').value.trim();
    const count = cartCount();
    const order = {
      number: 'NP-' + String(Date.now()).slice(-6),
      customer: {
        name: name,
        email: $('#co-email').value.trim(),
        phone: $('#co-phone').value.trim(),
        address: $('#co-address').value.trim()
      },
      items: state.cart.slice(),
      total: cartTotal(),
      date: new Date().toISOString()
    };
    writeStore(sessionStorage, 'lastOrder', order);

    state.cart = [];
    saveCart();
    updateCartUI();
    cartView = 'success';

    $('#cart-title').textContent = 'Order placed';
    $('#cart-content').innerHTML = `
      <div class="drawer-body success">
        <div class="success-icon"><i class="fa-solid fa-check" aria-hidden="true"></i></div>
        <h3>Thank you, ${escapeHTML(firstName(name))}!</h3>
        <p>Your order <strong>#${order.number}</strong> for ${count} ${count === 1 ? 'pet' : 'pets'} (${money(order.total)}) has been placed.</p>
        <div class="success-actions"><button class="btn btn-dark" type="button" data-close>Done</button></div>
      </div>`;
    $('#cart-content .btn').focus();
    celebrate();
  }

  /* ---------------------------------------------------------------------
     6. Form validation
     --------------------------------------------------------------------- */
  const rules = {
    required: message => [value => String(value).trim() !== '', message],
    email: (message = 'Enter an email address like name@example.com.') =>
      [value => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value).trim()), message],
    phone: (message = 'Enter a phone number with at least 10 digits.') =>
      [value => /^[+\d\s\-()]+$/.test(String(value).trim()) && String(value).replace(/\D/g, '').length >= 10, message]
  };

  function setFieldError(input, message) {
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/);
    const errorId = ids.find(id => id.endsWith('-err'));
    const errorEl = errorId ? document.getElementById(errorId) : null;
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    if (errorEl) errorEl.textContent = message || '';
  }

  function checkField(input) {
    const value = input.type === 'checkbox' ? input.checked : input.value;
    const fieldRules = input._rules || [];
    for (let i = 0; i < fieldRules.length; i += 1) {
      const [test, message] = fieldRules[i];
      if (!test(value)) {
        setFieldError(input, message);
        return false;
      }
    }
    setFieldError(input, '');
    return true;
  }

  function validateFields(list) {
    let firstInvalid = null;
    list.forEach(([input, fieldRules]) => {
      if (!input) return;
      input._rules = fieldRules;
      if (!checkField(input) && !firstInvalid) firstInvalid = input;
    });
    if (firstInvalid) firstInvalid.focus();
    return !firstInvalid;
  }

  function watchErrors(form) {
    const recheck = event => {
      const input = event.target;
      if (input._rules && input.getAttribute('aria-invalid') === 'true') checkField(input);
    };
    form.addEventListener('input', recheck);
    form.addEventListener('change', recheck);
  }

  function clearErrors(form) {
    $$('[aria-invalid]', form).forEach(input => setFieldError(input, ''));
  }

  async function fakeRequest(button, ms = 750) {
    if (button) {
      button.classList.add('is-loading');
      button.disabled = true;
    }
    await wait(reduceMotion ? 200 : ms);
    if (button) {
      button.classList.remove('is-loading');
      button.disabled = false;
    }
  }

  /* ---------------------------------------------------------------------
     7. Adoption
     --------------------------------------------------------------------- */
  function setupAdoptionForm() {
    const form = $('#adopt-form');
    if (!form) return;
    form.addEventListener('submit', submitAdoptionForm);
    watchErrors(form);
  }

  function openAdoptionForm(petId) {
    const pet = state.adoptPets.find(p => p.id === String(petId));
    const modal = $('#adopt-modal');
    if (!pet || !modal) return;
    state.currentPetId = pet.id;

    $('#adopt-title').textContent = `Adopt ${pet.name}`;
    $('#adopt-sub').textContent = `${pet.breed}, ${pet.age}`;
    const thumb = $('#adopt-thumb');
    thumb.src = pet.image;

    const form = $('#adopt-form');
    form.reset();
    clearErrors(form);
    form.hidden = false;
    $('#pet-id').value = pet.id;
    $('#adopt-success').hidden = true;
    openDialog(modal);
  }

  async function submitAdoptionForm(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const ok = validateFields([
      [$('#ad-name'), [rules.required('Enter your full name.')]],
      [$('#ad-email'), [rules.required('Enter your email address.'), rules.email()]],
      [$('#ad-phone'), [rules.required('Enter your phone number.'), rules.phone()]],
      [$('#ad-age'), [
        [value => value === '' || Number(value) >= 18, 'Enter an age of 18 or over.'],
        [value => value === '' || Number(value) <= 100, 'Enter an age of 100 or under.']
      ]],
      [$('#ad-address'), [rules.required('Enter your address.')]],
      [$('#ad-consent'), [[value => value === true, 'Tick this box to confirm your details.']]]
    ]);
    if (!ok) return;

    const pet = state.adoptPets.find(p => p.id === state.currentPetId);
    const name = $('#ad-name').value.trim();
    await fakeRequest(form.querySelector('[type="submit"]'));
    markPetAsAdopted(state.currentPetId);

    form.hidden = true;
    const success = $('#adopt-success');
    success.innerHTML = `
      <div class="success-icon"><i class="fa-solid fa-heart" aria-hidden="true"></i></div>
      <h2>Application sent</h2>
      <p>Thank you, ${escapeHTML(firstName(name))}! We've received your application for ${escapeHTML(pet ? pet.name : 'your new friend')}. Our team will contact you to arrange a meet and greet.</p>
      <div class="success-actions"><button class="btn btn-dark" type="button" data-close>Done</button></div>`;
    success.hidden = false;
    success.querySelector('button').focus();
    celebrate();
  }

  function markPetAsAdopted(petId) {
    const id = String(petId);
    if (!state.adopted.includes(id)) {
      state.adopted.push(id);
      saveAdopted();
    }
    if (pageName() === 'adoption') renderListing();
    if ($('#pet-stack')) removeFromDeck(id);
  }

  /* ---------------------------------------------------------------------
     8. Favourites
     --------------------------------------------------------------------- */
  function toggleFavourite(button) {
    const key = button.dataset.fav;
    const saved = !state.favourites.includes(key);
    state.favourites = saved ? state.favourites.concat(key) : state.favourites.filter(k => k !== key);
    saveFavourites();

    $$(`[data-fav="${key}"]`).forEach(btn => {
      btn.setAttribute('aria-pressed', String(saved));
      btn.innerHTML = `<i class="fa-${saved ? 'solid' : 'regular'} fa-heart" aria-hidden="true"></i>`;
      btn.classList.remove('pop');
      void btn.offsetWidth;
      if (saved) btn.classList.add('pop');
    });

    updateSavedCount();
    if (filters.saved) renderListing();

    if (saved && !readStore(sessionStorage, 'favHint', false)) {
      writeStore(sessionStorage, 'favHint', true);
      showToast($('#saved-toggle') ? 'Saved. Use the Saved filter to find your favourites.' : 'Saved to your favourites.', 'info');
    }
  }

  /* ---------------------------------------------------------------------
     9. Listing pages: live filters, sorting, URL type filter
     --------------------------------------------------------------------- */
  const filters = { search: '', type: 'all', age: 'all', price: 'all', sort: 'featured', saved: false };
  const listingKind = () => (pageName() === 'adoption' ? 'adopt' : 'sale');
  const hasSaved = kind => state.favourites.some(key => key.indexOf(kind + '-') === 0);

  function inPriceRange(price, range) {
    switch (range) {
      case '0-100': return price <= 100;
      case '100-500': return price > 100 && price <= 500;
      case '500-1000': return price > 500 && price <= 1000;
      case '1000-1500': return price > 1000 && price < 1500;
      case '1500+': return price >= 1500;
      default: return true;
    }
  }

  function filterPets(list, kind) {
    const query = filters.search.toLowerCase();
    const result = list.filter(pet =>
      (filters.type === 'all' || pet.type === filters.type) &&
      (filters.age === 'all' || getAgeCategory(pet.age) === filters.age) &&
      (filters.price === 'all' || inPriceRange(pet.price, filters.price)) &&
      (!filters.saved || state.favourites.includes(kind + '-' + pet.id)) &&
      (!query || pet.name.toLowerCase().includes(query) || pet.breed.toLowerCase().includes(query))
    );
    const sorters = {
      name: (a, b) => a.name.localeCompare(b.name),
      'price-low': (a, b) => a.price - b.price,
      'price-high': (a, b) => b.price - a.price
    };
    return sorters[filters.sort] ? result.sort(sorters[filters.sort]) : result;
  }

  function renderListing() {
    const grid = $('#pet-grid');
    if (!grid) return;
    const kind = listingKind();
    const all = kind === 'adopt' ? state.adoptPets : state.salePets;
    if (!all.length) return;

    const pets = filterPets(all, kind);
    const count = $('#results-count');
    if (count) {
      count.textContent = pets.length === all.length
        ? `Showing all ${all.length} pets`
        : `Showing ${pets.length} of ${all.length} pets`;
    }
    grid.innerHTML = pets.length
      ? pets.map((pet, i) => (kind === 'adopt' ? adoptionCard(pet, i) : saleCard(pet, i))).join('')
      : emptyState(kind);
    grid.setAttribute('aria-busy', 'false');
  }

  function setupFilters() {
    const form = $('#filters');
    if (!form) return;
    const search = $('#search-input');
    const params = new URLSearchParams(location.search);
    const typeParam = (params.get('type') || '').toLowerCase();
    if (TYPE_LABELS[typeParam]) filters.type = typeParam;
    if (params.get('q')) {
      filters.search = params.get('q').trim();
      search.value = filters.search;
    }

    form.addEventListener('submit', event => {
      event.preventDefault();
      filters.search = search.value.trim();
      renderListing();
    });
    search.addEventListener('input', debounce(() => {
      filters.search = search.value.trim();
      renderListing();
    }));
    $$('.chip[data-type]', form).forEach(chip => chip.addEventListener('click', () => {
      filters.type = chip.dataset.type;
      syncFilterControls();
      syncURL();
      renderListing();
    }));
    const onSelect = (id, key) => {
      const select = $(id);
      if (select) select.addEventListener('change', () => { filters[key] = select.value; renderListing(); });
    };
    onSelect('#age-filter', 'age');
    onSelect('#price-filter', 'price');
    onSelect('#sort-filter', 'sort');

    const savedToggle = $('#saved-toggle');
    if (savedToggle) savedToggle.addEventListener('click', () => {
      filters.saved = !filters.saved;
      syncFilterControls();
      renderListing();
    });
    const clear = $('#clear-filters');
    if (clear) clear.addEventListener('click', clearFilters);

    syncFilterControls();
    updateSavedCount();
  }

  function syncFilterControls() {
    $$('.chip[data-type]').forEach(chip => chip.setAttribute('aria-pressed', String(chip.dataset.type === filters.type)));
    const savedToggle = $('#saved-toggle');
    if (savedToggle) {
      savedToggle.setAttribute('aria-pressed', String(filters.saved));
      savedToggle.querySelector('i').className = `fa-${filters.saved ? 'solid' : 'regular'} fa-heart`;
    }
    [['#age-filter', 'age'], ['#price-filter', 'price'], ['#sort-filter', 'sort']].forEach(([id, key]) => {
      const select = $(id);
      if (select) select.value = filters[key];
    });
  }

  function syncURL() {
    try {
      const url = new URL(location.href);
      if (filters.type === 'all') url.searchParams.delete('type');
      else url.searchParams.set('type', filters.type);
      history.replaceState(null, '', url);
    } catch (error) {
      /* some browsers block this for local files; filters still work */
    }
  }

  function clearFilters() {
    Object.assign(filters, { search: '', type: 'all', age: 'all', price: 'all', sort: 'featured', saved: false });
    const search = $('#search-input');
    if (search) search.value = '';
    syncFilterControls();
    syncURL();
    renderListing();
  }

  function updateSavedCount() {
    const kind = listingKind();
    const count = state.favourites.filter(key => key.indexOf(kind + '-') === 0).length;
    $$('[data-fav-count]').forEach(el => (el.textContent = count));
  }

  function initListing(loader) {
    setupFilters();
    loader()
      .then(renderListing)
      .catch(error => {
        console.error(error);
        const grid = $('#pet-grid');
        if (grid) {
          grid.innerHTML = errorState("Pets couldn't be loaded");
          grid.setAttribute('aria-busy', 'false');
        }
        const count = $('#results-count');
        if (count) count.textContent = '';
      });
  }

  /* ---------------------------------------------------------------------
     10. Pet details (pet store)
     --------------------------------------------------------------------- */
  function openPetDetails(id) {
    const pet = state.salePets.find(p => p.id === String(id));
    const modal = $('#details-modal');
    if (!pet || !modal) return;
    const name = escapeHTML(pet.name);
    $('#details-content').innerHTML = `
      <div class="quick">
        <div class="quick-media">
          <img src="${escapeHTML(pet.image)}" alt="${name}, ${escapeHTML(pet.breed)}">
          <span class="price-tag">${money(pet.price)}</span>
        </div>
        <div class="quick-info">
          <span class="tag tag--${pet.type}">${typeLabel(pet.type)}</span>
          <h2 class="quick-name" id="details-title">${name}</h2>
          <p class="quick-breed">${escapeHTML(pet.breed)}</p>
          <dl class="quick-facts">
            <div><dt>Age</dt><dd>${escapeHTML(pet.age)}</dd></div>
            <div><dt>Price</dt><dd>${money(pet.price)}</dd></div>
          </dl>
          <p class="quick-desc">${escapeHTML(pet.description)}</p>
          <h3 class="quick-sub">Health</h3>
          ${healthList(pet)}
          <div class="quick-actions">
            <span class="cart-slot" data-cart-slot="${pet.id}">${cartButton(pet)}</span>
          </div>
        </div>
      </div>`;
    openDialog(modal);
  }

  /* ---------------------------------------------------------------------
     11. Home: the "meet the next one" deck
     --------------------------------------------------------------------- */
  const deck = { pets: [], index: 0, busy: false };
  const deckSize = () => Math.min(3, deck.pets.length);

  function deckCard(pet, pos) {
    const name = escapeHTML(pet.name);
    return `
      <article class="stack-card" data-pos="${pos}" data-id="${pet.id}">
        <div class="stack-photo">
          <img src="${escapeHTML(pet.image)}" alt="${name}, ${escapeHTML(pet.breed)}" draggable="false">
          <span class="tag tag--${pet.type}">${typeLabel(pet.type)}</span>
          ${favouriteButton('adopt-' + pet.id, pet.name)}
        </div>
        <p class="stack-note" aria-hidden="true">Hi, I'm ${name}!</p>
        <div class="stack-body">
          <h3 class="stack-name">${name}</h3>
          <p class="stack-meta">${escapeHTML(pet.breed)}, ${escapeHTML(pet.age)}</p>
          <p class="stack-desc">${escapeHTML(pet.description)}</p>
          ${healthList(pet)}
          <div class="stack-actions">
            <button class="btn btn-primary btn-block" type="button" data-adopt="${pet.id}">Adopt ${name}</button>
          </div>
        </div>
      </article>`;
  }

  function renderDeck(deal) {
    const stack = $('#pet-stack');
    if (!stack) return;
    const total = deck.pets.length;

    if (!total) {
      stack.innerHTML = `
        <div class="stack-card stack-empty" data-pos="0">
          <div>
            <div class="state-icon"><i class="fa-solid fa-heart" aria-hidden="true"></i></div>
            <h3>Everyone has a home</h3>
            <p>Every adoption pet has found a family. Take a look at the pet store instead.</p>
            <a class="btn btn-dark" href="sales.html">Visit the pet store</a>
          </div>
        </div>`;
      updateDeckControls();
      return;
    }

    const size = deckSize();
    const cards = [];
    for (let k = size - 1; k >= 0; k -= 1) cards.push(deckCard(deck.pets[(deck.index + k) % total], k));
    stack.innerHTML = cards.join('');
    lockHiddenCards();

    if (deal && !reduceMotion) {
      stack.classList.add('is-dealing');
      setTimeout(() => stack.classList.remove('is-dealing'), 1600);
    }
    updateDeckControls();
  }

  function lockHiddenCards() {
    $$('#pet-stack .stack-card').forEach(card => {
      const hidden = card.dataset.pos !== '0' || card.classList.contains('is-leaving') || card.classList.contains('is-leaving-right');
      card.inert = hidden;
      if (hidden) card.setAttribute('aria-hidden', 'true');
      else card.removeAttribute('aria-hidden');
    });
  }

  function updateDeckControls() {
    const total = deck.pets.length;
    const count = $('#stack-count');
    const pet = deck.pets[deck.index];
    if (count) {
      count.innerHTML = total
        ? `<span class="sr-only">Now showing ${escapeHTML(pet.name)}. </span>${deck.index + 1} of ${total} pets waiting for a home`
        : 'No pets waiting right now';
    }
    ['#stack-prev', '#stack-next'].forEach(id => {
      const button = $(id);
      if (button) button.disabled = total < 2;
    });
  }

  function shiftDeck(step, direction) {
    const stack = $('#pet-stack');
    const total = deck.pets.length;
    if (!stack || total < 2 || deck.busy) return;

    if (reduceMotion) {
      deck.index = (deck.index + step + total) % total;
      renderDeck(false);
      return;
    }

    deck.busy = true;
    const size = deckSize();
    const cards = $$('.stack-card', stack);

    if (step > 0) {
      const top = cards.find(card => card.dataset.pos === '0');
      top.classList.add(direction === 'right' ? 'is-leaving-right' : 'is-leaving');
      cards.forEach(card => {
        if (card !== top) card.dataset.pos = String(Number(card.dataset.pos) - 1);
      });
      deck.index = (deck.index + 1) % total;

      const incoming = toElement(deckCard(deck.pets[(deck.index + size - 1) % total], 3));
      stack.prepend(incoming);
      void incoming.offsetWidth;
      incoming.dataset.pos = String(size - 1);
      setTimeout(() => {
        top.remove();
        deck.busy = false;
      }, 480);
    } else {
      deck.index = (deck.index - 1 + total) % total;
      cards.forEach(card => {
        const next = Number(card.dataset.pos) + 1;
        card.dataset.pos = String(next >= size ? 3 : next);
      });
      const incoming = toElement(deckCard(deck.pets[deck.index], 0));
      incoming.classList.add('is-returning');
      stack.append(incoming);
      void incoming.offsetWidth;
      incoming.classList.remove('is-returning');
      setTimeout(() => {
        $$('.stack-card[data-pos="3"]', stack).forEach(card => card.remove());
        deck.busy = false;
      }, 480);
    }

    lockHiddenCards();
    updateDeckControls();
  }

  function enableSwipe(stack) {
    let drag = null;

    stack.addEventListener('pointerdown', event => {
      const card = event.target.closest('.stack-card[data-pos="0"]');
      if (!card || event.button > 0 || event.target.closest('button, a') || deck.pets.length < 2 || deck.busy) return;
      drag = { card: card, id: event.pointerId, x: event.clientX, dx: 0 };
      card.setPointerCapture(event.pointerId);
      card.classList.add('is-dragging');
    });

    stack.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id) return;
      drag.dx = event.clientX - drag.x;
      drag.card.style.transform = `translateX(${drag.dx}px) rotate(${drag.dx / 16}deg)`;
    });

    const release = event => {
      if (!drag || event.pointerId !== drag.id) return;
      const card = drag.card;
      const dx = drag.dx;
      drag = null;
      card.classList.remove('is-dragging');
      card.style.transform = '';
      if (Math.abs(dx) > 80) shiftDeck(1, dx > 0 ? 'right' : 'left');
    };
    stack.addEventListener('pointerup', release);
    stack.addEventListener('pointercancel', release);
  }

  function removeFromDeck(id) {
    const position = deck.pets.findIndex(pet => pet.id === id);
    if (position === -1) return;
    deck.pets.splice(position, 1);
    if (position < deck.index) deck.index -= 1;
    if (deck.index >= deck.pets.length) deck.index = 0;
    renderDeck(false);
  }

  function setupDeck(pets) {
    const stack = $('#pet-stack');
    if (!stack) return;
    deck.pets = pets.filter(pet => !state.adopted.includes(pet.id));
    deck.index = 0;
    renderDeck(true);

    const next = $('#stack-next');
    const prev = $('#stack-prev');
    if (next) next.addEventListener('click', () => shiftDeck(1));
    if (prev) prev.addEventListener('click', () => shiftDeck(-1));
    const meet = $('.meet');
    if (meet) meet.addEventListener('keydown', event => {
      if (event.key === 'ArrowRight') shiftDeck(1);
      if (event.key === 'ArrowLeft') shiftDeck(-1);
    });
    enableSwipe(stack);
  }

  function deckError() {
    const stack = $('#pet-stack');
    if (!stack) return;
    const fromFolder = location.protocol === 'file:';
    stack.innerHTML = `
      <div class="stack-card stack-empty" data-pos="0">
        <div>
          <div class="state-icon"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i></div>
          <h3>Pets couldn't be loaded</h3>
          <p>${fromFolder
            ? 'Open the site through a local server (for example Live Server in VS Code) so the browser can read pets.xml.'
            : 'Check your internet connection, then refresh the page.'}</p>
        </div>
      </div>`;
    const count = $('#stack-count');
    if (count) count.textContent = '';
    ['#stack-prev', '#stack-next'].forEach(id => {
      const button = $(id);
      if (button) button.disabled = true;
    });
  }

  /* ---------------------------------------------------------------------
     12. Home: animal tiles + pet store scroller
     --------------------------------------------------------------------- */
  function fillTypeTiles(adopt, sale) {
    ['dog', 'cat', 'rabbit'].forEach(type => {
      const toAdopt = adopt.filter(pet => pet.type === type);
      const inShop = sale.filter(pet => pet.type === type);
      const count = $(`[data-type-count="${type}"]`);
      if (count && (adopt.length || sale.length)) count.textContent = `${toAdopt.length} to adopt, ${inShop.length} in the shop`;
      const faces = $(`[data-type-faces="${type}"]`);
      if (faces) {
        faces.innerHTML = toAdopt.slice(0, 2).concat(inShop.slice(0, 2)).slice(0, 3)
          .map(pet => `<img src="${escapeHTML(pet.image)}" alt="" loading="lazy">`).join('');
      }
    });
  }

  function loadFeaturedPets(pets) {
    const scroller = $('#shop-scroller');
    if (!scroller) return;
    scroller.innerHTML = pets.map((pet, i) => saleCard(pet, i)).join('');
    scroller.setAttribute('aria-busy', 'false');
    setupScroller(scroller);
  }

  function scrollerError() {
    const scroller = $('#shop-scroller');
    if (!scroller) return;
    scroller.classList.add('is-error');
    scroller.innerHTML = errorState("Pets couldn't be loaded");
    scroller.setAttribute('aria-busy', 'false');
    $$('[data-scroll]').forEach(button => (button.disabled = true));
  }

  function setupScroller(scroller) {
    const prev = $('[data-scroll="prev"]');
    const next = $('[data-scroll="next"]');
    const distance = () => Math.max(scroller.clientWidth * 0.85, 260);
    const behavior = reduceMotion ? 'auto' : 'smooth';
    if (prev) prev.addEventListener('click', () => scroller.scrollBy({ left: -distance(), behavior: behavior }));
    if (next) next.addEventListener('click', () => scroller.scrollBy({ left: distance(), behavior: behavior }));
    const update = () => {
      if (prev) prev.disabled = scroller.scrollLeft <= 4;
      if (next) next.disabled = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 4;
    };
    scroller.addEventListener('scroll', debounce(update, 60), { passive: true });
    window.addEventListener('resize', debounce(update, 150));
    update();
  }

  /* ---------------------------------------------------------------------
     13. Home: donations
     --------------------------------------------------------------------- */
  function setupDonation() {
    const form = $('#donate-form');
    if (!form) return;
    const custom = $('#amt-custom');
    const label = $('#donate-btn-label');
    const error = $('#amount-error');

    const amount = () => {
      if (custom.value.trim() !== '') return Math.round(parseFloat(custom.value) * 100) / 100;
      const checked = form.querySelector('input[name="amount"]:checked');
      return checked ? Number(checked.value) : 0;
    };
    const sync = () => {
      const value = amount();
      label.textContent = value >= 1 ? `Donate ${money(value)}` : 'Donate';
    };
    const clearError = () => {
      error.textContent = '';
      custom.removeAttribute('aria-invalid');
    };

    form.addEventListener('change', event => {
      if (event.target.name === 'amount') {
        custom.value = '';
        clearError();
      }
      sync();
    });
    custom.addEventListener('input', () => {
      if (custom.value.trim() !== '') $$('input[name="amount"]', form).forEach(radio => (radio.checked = false));
      clearError();
      sync();
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      handleDonation(amount());
    });
    sync();
  }

  function handleDonation(amount) {
    const error = $('#amount-error');
    const custom = $('#amt-custom');
    if (!(amount >= 1)) {
      error.textContent = 'Choose an amount, or enter one of $1 or more.';
      custom.setAttribute('aria-invalid', 'true');
      custom.focus();
      return;
    }
    state.donationAmount = amount;
    openDonationModal();
  }

  function openDonationModal() {
    const modal = $('#donate-modal');
    if (!modal) return;
    const form = $('#card-form');
    form.reset();
    clearErrors(form);
    form.hidden = false;
    $('#donate-success').hidden = true;
    $('#donate-summary').textContent = `You're donating ${money(state.donationAmount)} to help pets in need.`;
    $('#card-submit-label').textContent = `Donate ${money(state.donationAmount)}`;
    openDialog(modal);
  }

  function validExpiry(value) {
    const match = String(value).match(/^(\d{2})\/(\d{2})$/);
    if (!match) return false;
    const month = Number(match[1]);
    const year = 2000 + Number(match[2]);
    const endOfMonth = new Date(year, month, 0, 23, 59, 59);
    return endOfMonth >= new Date();
  }

  function setupCardForm() {
    const form = $('#card-form');
    if (!form) return;
    const number = $('#card-number');
    const expiry = $('#card-exp');
    const cvv = $('#card-cvv');

    number.addEventListener('input', () => {
      number.value = number.value.replace(/\D/g, '').slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 ');
    });
    expiry.addEventListener('input', () => {
      let digits = expiry.value.replace(/\D/g, '').slice(0, 4);
      if (digits.length === 1 && Number(digits) > 1) digits = '0' + digits;
      expiry.value = digits.length > 2 ? digits.slice(0, 2) + '/' + digits.slice(2) : digits;
    });
    cvv.addEventListener('input', () => {
      cvv.value = cvv.value.replace(/\D/g, '').slice(0, 4);
    });

    form.addEventListener('submit', processDonation);
    watchErrors(form);
  }

  async function processDonation(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const ok = validateFields([
      [$('#card-name'), [rules.required('Enter the name shown on the card.')]],
      [$('#card-number'), [
        rules.required('Enter your card number.'),
        [value => { const digits = value.replace(/\D/g, ''); return digits.length >= 13 && digits.length <= 19; }, 'Enter a card number of 13 to 19 digits.']
      ]],
      [$('#card-exp'), [
        rules.required('Enter the expiry date.'),
        [value => /^\d{2}\/\d{2}$/.test(value), 'Use the format MM/YY.'],
        [value => Number(value.slice(0, 2)) >= 1 && Number(value.slice(0, 2)) <= 12, 'Enter a month from 01 to 12.'],
        [validExpiry, 'This card has expired. Check the date.']
      ]],
      [$('#card-cvv'), [
        rules.required('Enter the security code.'),
        [value => /^\d{3,4}$/.test(value), 'The security code is 3 or 4 digits.']
      ]]
    ]);
    if (!ok) return;

    await fakeRequest(form.querySelector('[type="submit"]'));
    const amount = state.donationAmount;
    form.reset(); // card details are never kept
    form.hidden = true;

    const success = $('#donate-success');
    success.innerHTML = `
      <div class="success-icon"><i class="fa-solid fa-hand-holding-heart" aria-hidden="true"></i></div>
      <h2>Thank you!</h2>
      <p>Your ${money(amount)} donation helps us give food, shelter and medical care to pets in need.</p>
      <div class="success-actions"><button class="btn btn-dark" type="button" data-close>Done</button></div>`;
    success.hidden = false;
    success.querySelector('button').focus();
    celebrate();
  }

  /* ---------------------------------------------------------------------
     14. Home: chatty dog + video
     --------------------------------------------------------------------- */
  function setupChattyDog() {
    const button = $('#buddy-btn');
    const bubble = $('#buddy-bubble');
    const text = $('#buddy-text');
    const close = $('#buddy-close');
    if (!button || !bubble || !text) return;

    const messages = [
      'Hi there! Looking for a new furry friend? I can help! 🐾',
      'Did you know? Pets reduce stress and make you happier!',
      'I was adopted from Nifty Pets last year!',
      'We have lots of friends waiting for homes!',
      'Adoption saves lives! Consider adopting!',
      'Pets = unconditional love! ❤️',
      'Check out our adoption page for cute buddies!',
      "A pet's love is the best medicine!",
      'Every pet deserves a loving home 💕'
    ];
    let index = 0;

    const show = () => {
      text.textContent = messages[index];
      bubble.hidden = false;
      if (!reduceMotion) {
        bubble.classList.remove('is-new');
        void bubble.offsetWidth;
        bubble.classList.add('is-new');
      }
    };

    function toggleDogMessage() {
      if (!bubble.hidden) index = (index + 1) % messages.length;
      show();
      writeStore(sessionStorage, 'buddyQuiet', false);
    }

    let autoHide = null;
    button.addEventListener('click', () => {
      clearTimeout(autoHide);
      toggleDogMessage();
    });
    if (close) close.addEventListener('click', () => {
      clearTimeout(autoHide);
      bubble.hidden = true;
      writeStore(sessionStorage, 'buddyQuiet', true);
      button.focus();
    });

    // Say hello once on wide screens only; on phones the bubble would cover the pets, so it waits for a tap.
    const wideScreen = window.matchMedia('(min-width: 861px)').matches;
    if (wideScreen && !readStore(sessionStorage, 'buddyQuiet', false)) {
      setTimeout(() => {
        show();
        autoHide = setTimeout(() => (bubble.hidden = true), 9000);
      }, 2200);
    }
  }

  function setupVideo() {
    const video = $('#about-video');
    const toggle = $('#video-toggle');
    if (!video || !toggle) return;
    const sync = () => {
      const paused = video.paused;
      toggle.setAttribute('aria-label', paused ? 'Play video' : 'Pause video');
      toggle.innerHTML = `<i class="fa-solid ${paused ? 'fa-play' : 'fa-pause'}" aria-hidden="true"></i>`;
    };
    toggle.addEventListener('click', () => {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    });
    video.addEventListener('play', sync);
    video.addEventListener('pause', sync);
    const source = video.querySelector('source');
    if (source) source.addEventListener('error', () => (toggle.hidden = true));
    if (!reduceMotion) video.play().catch(() => {});
    sync();
  }

  /* ---------------------------------------------------------------------
     15. Dialogs (native <dialog>: focus trap + Esc for free)
     --------------------------------------------------------------------- */
  let returnFocus = null;

  function openDialog(dialog) {
    if (!dialog) return;
    returnFocus = document.activeElement;
    const root = document.documentElement;
    if (!root.classList.contains('has-dialog')) {
      root.style.setProperty('--scrollbar-w', (window.innerWidth - root.clientWidth) + 'px');
    }
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    root.classList.add('has-dialog');
  }

  function closeDialog(dialog) {
    if (!dialog || !dialog.open || dialog.classList.contains('is-closing')) return;
    const panel = dialog.firstElementChild;
    const finish = () => {
      dialog.classList.remove('is-closing');
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    };
    if (reduceMotion || !panel) {
      finish();
      return;
    }
    dialog.classList.add('is-closing');
    const onEnd = event => {
      if (event.target !== panel) return;
      panel.removeEventListener('animationend', onEnd);
      finish();
    };
    panel.addEventListener('animationend', onEnd);
    setTimeout(() => {
      if (!dialog.classList.contains('is-closing')) return;
      panel.removeEventListener('animationend', onEnd);
      finish();
    }, 450);
  }

  function setupDialogs() {
    $$('dialog').forEach(dialog => {
      dialog.addEventListener('cancel', event => {
        event.preventDefault();
        closeDialog(dialog);
      });
      dialog.addEventListener('click', event => {
        if (event.target === dialog) closeDialog(dialog);
      });
      dialog.addEventListener('close', () => {
        if (dialog.id === 'cart-drawer') cartView = 'items';
        if (document.querySelector('dialog[open]')) return;
        document.documentElement.classList.remove('has-dialog');
        const target = isVisible(returnFocus) ? returnFocus : $('#main');
        if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
      });
    });
  }

  /* ---------------------------------------------------------------------
     16. Toasts + confetti
     --------------------------------------------------------------------- */
  function showToast(message, type, action) {
    const host = document.querySelector('dialog[open]') || document.body;
    let region = Array.from(host.children).find(el => el.classList.contains('toast-region'));
    if (!region) {
      region = document.createElement('div');
      region.className = 'toast-region';
      region.setAttribute('role', 'status');
      region.setAttribute('aria-live', 'polite');
      host.appendChild(region);
    }

    const icons = { success: 'fa-check', error: 'fa-exclamation', info: 'fa-paw' };
    const toast = document.createElement('div');
    toast.className = `toast toast--${type || 'info'}`;
    toast.innerHTML = `
      <span class="toast-icon" aria-hidden="true"><i class="fa-solid ${icons[type] || icons.info}"></i></span>
      <p class="toast-msg"></p>
      ${action ? '<button class="toast-action" type="button"></button>' : ''}
      <button class="toast-close" type="button" aria-label="Dismiss"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
    toast.querySelector('.toast-msg').textContent = message;

    let timer = null;
    const dismiss = () => {
      clearTimeout(timer);
      if (!toast.isConnected || toast.classList.contains('is-leaving')) return;
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), reduceMotion ? 0 : 280);
    };
    if (action) {
      const button = toast.querySelector('.toast-action');
      button.textContent = action.label;
      button.addEventListener('click', () => {
        dismiss();
        action.onClick();
      });
    }
    toast.querySelector('.toast-close').addEventListener('click', dismiss);
    toast.addEventListener('mouseenter', () => clearTimeout(timer));
    toast.addEventListener('mouseleave', () => (timer = setTimeout(dismiss, 2000)));

    region.appendChild(toast);
    while (region.children.length > 3) region.firstElementChild.remove();
    timer = setTimeout(dismiss, 4500);
  }

  function celebrate() {
    if (reduceMotion) return;
    const host = document.querySelector('dialog[open]') || document.body;
    const layer = document.createElement('div');
    layer.className = 'confetti';
    layer.setAttribute('aria-hidden', 'true');
    const colours = ['#FF7A1A', '#FFD84D', '#2B2D42', '#DADEFF', '#CDEFD9', '#FFD9BD'];
    for (let i = 0; i < 70; i += 1) {
      const piece = document.createElement('i');
      piece.style.left = Math.random() * 100 + '%';
      piece.style.background = colours[i % colours.length];
      piece.style.setProperty('--dx', Math.round((Math.random() * 2 - 1) * 140) + 'px');
      piece.style.setProperty('--rot', Math.round(Math.random() * 900 - 450) + 'deg');
      piece.style.setProperty('--dur', (1.6 + Math.random() * 1.4).toFixed(2) + 's');
      piece.style.animationDelay = (Math.random() * 0.35).toFixed(2) + 's';
      layer.appendChild(piece);
    }
    host.appendChild(layer);
    setTimeout(() => layer.remove(), 3600);
  }

  /* ---------------------------------------------------------------------
     17. Page chrome: menu, header, back to top, year
     --------------------------------------------------------------------- */
  function setupMobileMenu() {
    const button = $('#menu-toggle');
    const nav = $('#main-nav');
    if (!button || !nav) return;
    const setOpen = open => {
      document.body.classList.toggle('nav-open', open);
      button.setAttribute('aria-expanded', String(open));
      button.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    };
    button.addEventListener('click', () => setOpen(!document.body.classList.contains('nav-open')));
    nav.addEventListener('click', event => {
      if (event.target.closest('a')) setOpen(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && document.body.classList.contains('nav-open')) {
        setOpen(false);
        button.focus();
      }
    });
    document.addEventListener('click', event => {
      if (document.body.classList.contains('nav-open') && !event.target.closest('.site-header')) setOpen(false);
    });
    const wide = window.matchMedia('(min-width: 861px)');
    const onWide = () => { if (wide.matches) setOpen(false); };
    if (wide.addEventListener) wide.addEventListener('change', onWide);
  }

  function setupScrollUI() {
    const header = $('#site-header');
    const toTop = $('#to-top');
    let ticking = false;
    const update = () => {
      const y = window.scrollY;
      if (header) header.classList.toggle('is-scrolled', y > 8);
      if (toTop) toTop.classList.toggle('is-visible', y > 700);
      document.body.classList.toggle('past-hero', y > 640);
      ticking = false;
    };
    window.addEventListener('scroll', () => {
      if (!ticking) {
        requestAnimationFrame(update);
        ticking = true;
      }
    }, { passive: true });
    update();
    if (toTop) toTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      const skip = $('.skip-link');
      if (skip) skip.focus({ preventScroll: true });
    });
  }

  function setupDelegation() {
    const selector = '[data-adopt], [data-add-cart], [data-open-cart], [data-details], [data-fav], [data-remove], [data-checkout], [data-back-to-cart], [data-clear-filters], [data-reload], [data-close]';
    document.addEventListener('click', event => {
      const target = event.target.closest(selector);
      if (!target || target.disabled) return;
      const data = target.dataset;
      if ('adopt' in data) openAdoptionForm(data.adopt);
      else if ('addCart' in data) addToCart(data.addCart);
      else if ('openCart' in data) openCart();
      else if ('details' in data) openPetDetails(data.details);
      else if ('fav' in data) toggleFavourite(target);
      else if ('remove' in data) removeItem(data.remove);
      else if ('checkout' in data) renderCart('checkout');
      else if ('backToCart' in data) renderCart('items');
      else if ('clearFilters' in data) clearFilters();
      else if ('reload' in data) location.reload();
      else if ('close' in data) closeDialog(target.closest('dialog'));
    });
  }

  /* ---------------------------------------------------------------------
     18. Start
     --------------------------------------------------------------------- */
  function initHome() {
    setupVideo();
    setupDonation();
    setupCardForm();
    setupChattyDog();
    Promise.allSettled([getAdoptionPets(), getSalePets()]).then(results => {
      const adopt = results[0];
      const sale = results[1];
      const adoptPets = adopt.status === 'fulfilled' ? adopt.value : [];
      const salePets = sale.status === 'fulfilled' ? sale.value : [];
      if (adopt.status === 'fulfilled') setupDeck(adoptPets);
      else { console.error(adopt.reason); deckError(); }
      if (sale.status === 'fulfilled') loadFeaturedPets(salePets);
      else { console.error(sale.reason); scrollerError(); }
      fillTypeTiles(adoptPets, salePets);
      updateCartUI();
    });
  }

  function init() {
    setupDelegation();
    setupDialogs();
    setupMobileMenu();
    setupScrollUI();
    setupAdoptionForm();
    updateCartUI();
    $$('[data-year]').forEach(el => (el.textContent = new Date().getFullYear()));

    const page = pageName();
    if (page === 'home') initHome();
    else if (page === 'adoption') initListing(getAdoptionPets);
    else if (page === 'shop') initListing(getSalePets);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
