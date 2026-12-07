(function (root) {
  'use strict';

  const matrix = 'Comeri VW Matriz';
  const profiles = [
    { id: 'igor', name: 'Igor Bernardino', label: 'Desenvolvedor-admin', role: 'admin' },
    { id: 'eduardo', name: 'Eduardo Maziero', label: 'Gerente Matriz', role: 'manager', store: matrix },
    { id: 'teste1', name: 'Vendedor A', label: 'teste1', role: 'seller', store: matrix },
    { id: 'teste2', name: 'Vendedor B', label: 'teste2', role: 'seller', store: matrix },
    { id: 'teste3', name: 'Vendedor C', label: 'teste3', role: 'seller', store: matrix },
  ];

  const directory = { matrix, profiles };
  if (typeof module === 'object') module.exports = directory;
  else root.GiroProfiles = directory;
})(globalThis);
