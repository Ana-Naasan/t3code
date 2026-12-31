// oxlint-disable-next-line no-unused-vars -- Chrome calls this in an isolated world on the top frame.
function fillApprovedField(origin, selector, field, value, expiresAt) {
  // Check and mutate synchronously in one document, without following a locator into a new frame.
  if (
    window !== window.top ||
    location.protocol !== "https:" ||
    location.origin !== origin ||
    window.origin !== origin ||
    !value
  )
    return false;
  const matches = document.querySelectorAll(selector);
  const target = matches[0];
  if (
    matches.length !== 1 ||
    !(target instanceof HTMLInputElement) ||
    target.matches(":disabled") ||
    target.readOnly ||
    !target.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
    !target.getClientRects().length
  )
    return false;
  const types = {
    username: ["text", "email", "tel"],
    password: ["password"],
    totp: ["text", "password", "tel", "number"],
    email_otp: ["text", "password", "tel", "number"],
  };
  if (!types[field]?.includes(target.type)) return false;
  if (target.form && new URL(target.form.action).origin !== origin) return false;
  // The snapshot redactor also recognizes text-security on non-password inputs.
  target.style.setProperty("-webkit-text-security", "disc", "important");
  if (getComputedStyle(target).getPropertyValue("-webkit-text-security") !== "disc") return false;
  if (!Number.isSafeInteger(expiresAt) || Date.now() >= expiresAt) return false;
  target.value = value;
  target.dispatchEvent(new Event("input", { bubbles: true }));
  target.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}
