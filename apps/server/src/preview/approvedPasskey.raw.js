// oxlint-disable-next-line no-unused-vars -- Chrome calls this in an isolated world on the top frame.
function triggerApprovedPasskey(origin, selector, expiresAt) {
  if (
    window !== window.top ||
    location.protocol !== "https:" ||
    location.origin !== origin ||
    window.origin !== origin ||
    !Number.isSafeInteger(expiresAt) ||
    Date.now() >= expiresAt
  )
    return false;
  const matches = document.querySelectorAll(selector);
  const target = matches[0];
  if (
    matches.length !== 1 ||
    !(target instanceof HTMLElement) ||
    target.matches(":disabled") ||
    target.getAttribute("aria-disabled") === "true" ||
    !target.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
    !target.getClientRects().length
  )
    return false;
  target.click();
  return true;
}
