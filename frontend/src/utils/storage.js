// Đọc JSON
export function readJSON(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

// Báo dữ liệu thay đổi
export function notifyChange(eventName) {
  window.dispatchEvent(new CustomEvent(eventName));
}

const resetHandlers = [];

export function onResetStores(handler) {
  resetHandlers.push(handler);
}

export function createStore(eventName, initial) {
  let value = initial;
  let loaded = false;
  onResetStores(() => {
    value = initial;
    loaded = false;
  });
  return {
    get: () => value,
    isLoaded: () => loaded,
    set(next) {
      value = next;
      notifyChange(eventName);
    },
    // Đồng bộ dữ liệu từ server
    sync(next) {
      const first = !loaded;
      loaded = true;
      if (!first && JSON.stringify(next) === JSON.stringify(value)) return;
      value = next;
      notifyChange(eventName);
    },
  };
}

// Xóa dữ liệu của người vừa đăng xuất
export function resetStores() {
  resetHandlers.forEach((handler) => handler());
}
