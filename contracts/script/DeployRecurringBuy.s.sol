// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {RecurringBuy} from "../RecurringBuy.sol";

/// @notice Deploys RecurringBuy on Base mainnet. It has no constructor arguments, owner or admin: every address it
/// uses is a constant (Bankr's hook and lens, Uniswap's router and Permit2, USDC, Coinbase's Spend Permission
/// Manager), so the deployer holds no power over it afterwards.
/// @dev Simulate first (nothing is sent):
///   forge script contracts/script/DeployRecurringBuy.s.sol --rpc-url https://mainnet.base.org --account <keystore>
/// Then, with Ramit's go only (Base mainnet is real money), add --broadcast and --verify. After deploying, put the
/// address in `RECURRING_BUY` (src/lib/recurring.ts), or set VITE_RECURRING_ADDRESS and RECURRING_ADDRESS to try it
/// on staging first.
contract DeployRecurringBuy is Script {
    function run() external returns (RecurringBuy rb) {
        require(block.chainid == 8453, "Base mainnet only");
        vm.startBroadcast();
        rb = new RecurringBuy();
        vm.stopBroadcast();
        console2.log("RecurringBuy", address(rb));
    }
}
