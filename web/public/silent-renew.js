// Passes the prompt=none callback URL from the hidden iframe to angular-auth-oidc-client in the parent window.
(function () {
  if (window.parent === window) {
    return;
  }
  var frame = window.frameElement;
  window.parent.dispatchEvent(
    new CustomEvent('oidc-silent-renew-message', {
      detail: { url: window.location.href, srcFrameId: frame ? frame.id : undefined },
    }),
  );
})();
