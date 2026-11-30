/** DVR-owned image gallery. Shared by the legacy carrier and future native client entry. */
export function createClientImagePresentation(React) {
  function PresentedImage(props) {
    var attachment = props.attachment;
    var load = props.load;
    var labels = props.labels;
    var tile = props.tile === true;
    var state = React.useState(null);
    var src = state[0];
    var setSrc = state[1];
    var failedState = React.useState(false);
    var failed = failedState[0];
    var setFailed = failedState[1];
    var attemptState = React.useState(0);
    var attempt = attemptState[0];
    var setAttempt = attemptState[1];
    var openState = React.useState(false);
    var open = openState[0];
    var setOpen = openState[1];

    React.useEffect(function(){
      var live = true;
      setSrc(null);
      setFailed(false);
      Promise.resolve().then(function(){ return load(attachment); }).then(
        function(url){ if (live) setSrc(url); },
        function(){ if (live) setFailed(true); }
      );
      return function(){ live = false; };
    }, [attachment, load, attempt]);

    React.useEffect(function(){
      if (!open || typeof document === 'undefined') return undefined;
      var onKeyDown = function(event){ if (event && event.key === 'Escape') setOpen(false); };
      document.addEventListener('keydown', onKeyDown);
      return function(){ document.removeEventListener('keydown', onKeyDown); };
    }, [open]);

    var label = attachment && attachment.name ? attachment.name : labels.image;
    var box = tile
      ? { width: 64, height: 64 }
      : { maxWidth: 240, maxHeight: 240 };
    var frameStyle = Object.assign({
      appearance: 'none',
      border: '1px solid var(--dsw-alias-border-l2)',
      borderRadius: 8,
      background: 'var(--dsw-alias-bg-layer-3)',
      padding: 0,
      overflow: 'hidden',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      cursor: src ? 'zoom-in' : failed ? 'pointer' : 'default'
    }, box);

    if (failed) {
      return React.createElement('button', {
        type: 'button',
        title: labels.loadFailed,
        onClick: function(){ setAttempt(function(value){ return value + 1; }); },
        style: Object.assign({}, frameStyle, {
          minWidth: tile ? 64 : 120,
          minHeight: tile ? 64 : 72,
          color: 'var(--dsw-alias-label-tertiary)',
          font: 'inherit',
          fontSize: 12,
          padding: 8
        })
      }, labels.loadFailed);
    }

    var thumb = React.createElement('button', {
      type: 'button',
      title: labels.open,
      'aria-label': labels.openNamed(label),
      disabled: !src,
      onClick: function(){ if (src) setOpen(true); },
      style: frameStyle
    }, src
      ? React.createElement('img', {
          src: src,
          alt: label,
          style: tile
            ? { width: '100%', height: '100%', objectFit: 'cover', display: 'block' }
            : { maxWidth: 240, maxHeight: 240, width: 'auto', height: 'auto', display: 'block' }
        })
      : React.createElement('span', {
          style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, padding: 10 }
        }, labels.loading)
    );

    if (!open || !src) return thumb;
    var overlay = React.createElement('div', {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': labels.lightbox.dialog,
      onClick: function(event){ if (event.target === event.currentTarget) setOpen(false); },
      style: {
        position: 'fixed', inset: 0, zIndex: 11000, background: '#000b',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
        boxSizing: 'border-box'
      }
    },
      React.createElement('img', {
        src: src,
        alt: label,
        style: { maxWidth: '92vw', maxHeight: '88vh', objectFit: 'contain', borderRadius: 8 }
      }),
      React.createElement('button', {
        type: 'button',
        'aria-label': labels.lightbox.close,
        title: labels.lightbox.close,
        onClick: function(){ setOpen(false); },
        style: {
          position: 'fixed', top: 16, right: 18, width: 36, height: 36,
          borderRadius: 18, border: '1px solid #ffffff55', background: '#111c',
          color: '#fff', font: 'inherit', fontSize: 22, cursor: 'pointer'
        }
      }, '×')
    );
    return React.createElement(React.Fragment, null, thumb, overlay);
  }

  function ImageGallery(props) {
    var images = Array.isArray(props.images) ? props.images : [];
    if (images.length === 0) return null;
    var tile = images.length > 1;
    return React.createElement('div', {
      style: {
        display: 'flex', flexWrap: 'wrap', gap: 6,
        justifyContent: props.align === 'end' ? 'flex-end' : 'flex-start',
        alignItems: 'flex-start', maxWidth: '100%'
      }
    }, images.map(function(image, index){
      var attachment = image && image.attachment;
      var key = attachment && attachment.attachmentId
        ? String(attachment.attachmentId) + ':' + index
        : String(index);
      return React.createElement(PresentedImage, {
        key: key,
        attachment: attachment,
        load: props.load,
        labels: props.labels,
        tile: tile
      });
    }));
  }

  return { ImageGallery: ImageGallery };
}
