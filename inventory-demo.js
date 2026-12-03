(function (root) {
  const store = 'Estoque de demonstração';
  const vehicles = root.Giro.seed().stock.map((vehicle, index) => ({
    ...vehicle,
    id: `vw-report-demo-${index + 1}`,
    store,
  }));
  root.GiroComeriInventory = { stores: [store], vehicles };
})(globalThis);
