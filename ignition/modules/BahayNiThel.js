const { buildModule } = require("@nomicfoundation/hardhat-ignition/modules");

module.exports = buildModule("BahayNiThelModule", (m) => {
  const bahay = m.contract("BahayNiThel");
  return { bahay };
});