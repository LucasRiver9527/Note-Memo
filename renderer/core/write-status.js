// Presentation only. The two windows keep their own existing save queues.
function createWriteStatus(translate) {
  const status = document.getElementById('writeStatus');
  let timer;
  return key => {
    clearTimeout(timer);
    if (status.dataset.state !== key) {
      status.dataset.state = key;
      status.textContent = translate(key);
    }
    if (key === 'saved_edit') timer = setTimeout(() => {
      delete status.dataset.state;
      status.textContent = '';
    }, 1900);
  };
}
