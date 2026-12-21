'use strict';
const { open, founders } = require('./founders');
const db = open();
const api = founders(db);
const [table, id, action] = process.argv.slice(2);
if (!table) {
  for (const name of ['cards', 'orders', 'replies', 'followups']) {
    console.log(name);
    for (const r of db.prepare('SELECT * FROM ' + name + " WHERE status IN ('pending','approved')").all()) {
      const { owner, checkout, ...info } = r;
      console.log(JSON.stringify({ ...info, openCheckout: Boolean(checkout) }));
    }
  }
} else {
  api.review(table, Number(id), action);
  console.log('Saved', table, id, action);
}
db.close();
