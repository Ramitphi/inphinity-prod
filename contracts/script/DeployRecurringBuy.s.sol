// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {RecurringBuy} from "../RecurringBuy.sol";
import {KeeperRelay} from "../KeeperRelay.sol";

/// @notice Deploys RecurringBuy v2 and its KeeperRelay on Base mainnet.
/// - RecurringBuy has no constructor arguments, owner or admin: every address it uses is a constant (Bankr's hook and
///   lens, Uniswap's router and Permit2, USDC, Coinbase's Spend Permission Manager).
/// - KeeperRelay is the `executor` the app writes into every plan. Its owner (the deploying account) can add and
///   remove keeper keys and withdraw keeper fees; it can't touch users' funds or plans. The keeper key
///   `KEEPER` (overridable with the KEEPER env var) is its first operator.
/// @dev Simulate first (nothing is sent):
///   forge script contracts/script/DeployRecurringBuy.s.sol --rpc-url https://mainnet.base.org --account <keystore>
/// Then, with Ramit's go only (Base mainnet is real money), add --broadcast and --verify. Then put both addresses in
/// `RECURRING_BUY` and `RECURRING_RELAY` (src/lib/recurring.ts), or set VITE_RECURRING_ADDRESS / RECURRING_ADDRESS and
/// VITE_RECURRING_RELAY / RECURRING_RELAY to try them on staging first.
contract DeployRecurringBuy is Script {
    address constant KEEPER = 0xde6e8C99A59d3D1eb031F780E88e38f843939Bb6;

    function run() external returns (RecurringBuy rb, KeeperRelay relay) {
        require(block.chainid == 8453, "Base mainnet only");
        address keeper = vm.envOr("KEEPER", KEEPER);
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        rb = new RecurringBuy();
        relay = new KeeperRelay(rb, deployer, keeper);
        vm.stopBroadcast();
        console2.log("RecurringBuy", address(rb));
        console2.log("KeeperRelay ", address(relay));
        console2.log("relay owner ", deployer);
        console2.log("operator    ", keeper);
    }
}
