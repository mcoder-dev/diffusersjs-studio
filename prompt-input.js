/*
 * PromptInput — vanilla version of the PromptInput component.
 *
 * PromptInput: clicking anywhere in the rounded card focuses the textarea.
 * PromptInputTextarea: auto-sizes between 44px and 240px, Enter submits and
 *   Shift+Enter adds a newline (the submit handler lives in main.js).
 * PromptInputActions / PromptInputAction: the actions row inside the card;
 *   buttons with a `title` get a styled tooltip instead of the native one.
 */
;(function () {
  "use strict"

  const composer = document.getElementById("composer")
  if (!composer) return

  const input = composer.querySelector(".input-line")
  const textarea = document.getElementById("prompt")
  const actions = composer.querySelector(".prompt-actions")
  if (!input || !textarea) return

  // PromptInput: clicking the card focuses the textarea, but clicks on
  // controls inside it do not.
  input.addEventListener("click", (event) => {
    if (event.target.closest("button, a, input, select, textarea, label, [role=button]")) return
    textarea.focus({ preventScroll: true })
  })

  // PromptInputTextarea: auto-size up to the computed max-height (240px).
  function adjustHeight() {
    if (!textarea.offsetParent) return
    const max = parseFloat(getComputedStyle(textarea).maxHeight) || 240
    textarea.style.height = "auto"
    const next = Math.min(textarea.scrollHeight, max)
    textarea.style.height = next + "px"
    textarea.style.overflowY = textarea.scrollHeight > max ? "auto" : "hidden"
  }

  textarea.addEventListener("input", adjustHeight)
  textarea.addEventListener("focus", adjustHeight)
  window.addEventListener("resize", adjustHeight)

  // main.js sets textarea.value directly when switching models, restoring a
  // generation or picking an example, so resize on those writes too.
  const valueDescriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")
  Object.defineProperty(textarea, "value", {
    configurable: true,
    get() {
      return valueDescriptor.get.call(this)
    },
    set(next) {
      valueDescriptor.set.call(this, next)
      adjustHeight()
    },
  })

  // The composer is hidden for most of the record view; resize when it
  // becomes visible again (ResizeObserver fires as it regains layout).
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(adjustHeight).observe(textarea)
  }
  adjustHeight()

  // PromptInputAction: turn `title` into a styled tooltip and keep it in
  // sync when main.js changes the title (e.g. "Load model and Generate").
  function adoptTitle(button) {
    if (!button.hasAttribute("title")) return
    const text = button.getAttribute("title")
    button.removeAttribute("title")
    if (text) button.dataset.tooltip = text
    else delete button.dataset.tooltip
  }

  if (actions) {
    actions.querySelectorAll("button").forEach(adoptTitle)
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.attributeName === "title") adoptTitle(record.target)
      }
    }).observe(actions, { subtree: true, attributes: true, attributeFilter: ["title"] })
  }
})()
