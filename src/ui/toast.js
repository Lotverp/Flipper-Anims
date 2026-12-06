export class ToastManager {
  constructor(container) {
    this.container = container;
  }

  show(message, type = "info", duration = 3800) {
    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.setAttribute("role", "status");
    el.textContent = message;
    this.container.appendChild(el);

    setTimeout(() => {
      el.classList.add("toast-leave");
      setTimeout(() => el.remove(), 220);
    }, duration);
  }
}
