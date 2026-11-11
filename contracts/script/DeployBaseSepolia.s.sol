// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console2} from "forge-std/Script.sol";
import {StockExchange} from "../StockExchange.sol";
import {IndexFactory} from "../IndexFactory.sol";

/// @notice Deploys the Inphinity testnet stack on Base Sepolia: the oracle-priced StockExchange (the venue for
/// the 18-decimal mock stocks) and the IndexFactory, wires them, and lists the mock stocks at their catalog prices.
/// @dev Run (simulation first, then add --broadcast):
///   forge script contracts/script/DeployBaseSepolia.s.sol --rpc-url base_sepolia --account <keystore>
/// Env: FORWARDER (optional) is the price-report forwarder; it defaults to the deployer, which is fine while the
/// exchange stays in Admin price mode (owner sets prices with setPrices, each move capped at 5%).
/// After deploying: send stock inventory and a USDC reserve to the exchange (see README "Deploy").
contract DeployBaseSepolia is Script {
    address constant USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e; // Circle USDC, Base Sepolia

    struct Listing {
        address token;
        string name;
        string symbol;
        uint256 price; // USDC (6 decimals) per 1e18 token units
    }

    function run() external returns (StockExchange exchange, IndexFactory factory) {
        require(block.chainid == 84532, "Base Sepolia only");
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        address forwarder = vm.envOr("FORWARDER", deployer);

        exchange = new StockExchange(deployer, USDC, forwarder);
        factory = new IndexFactory(deployer, address(exchange), USDC, address(0)); // no naming registrar yet
        exchange.setTrustedFactory(address(factory));

        Listing[] memory l = _listings();
        for (uint256 i; i < l.length; ++i) {
            exchange.listExternalStock(l[i].token, l[i].name, l[i].symbol, l[i].price);
        }
        vm.stopBroadcast();

        console2.log("StockExchange", address(exchange));
        console2.log("IndexFactory ", address(factory));
        console2.log("Listed stocks", l.length);
    }

    /// @dev Mirrors src/lib/stocks.ts (listing prices from 6 Nov 2026).
    function _listings() internal pure returns (Listing[] memory l) {
        l = new Listing[](16);
        l[0] = Listing(0x4572E4D21199deA83a5E069361871512c31a3bBd, "Mock Apple", "tAAPL", 344_170000);
        l[1] = Listing(0xeFde44E09DDDc17d169760FC3922b55BEda7a53B, "Mock Microsoft", "tMSFT", 535_930000);
        l[2] = Listing(0x5263E1f5A05e6b3F733fA401042c6F9f4a09464f, "Mock NVIDIA", "tNVDA", 181_600000);
        l[3] = Listing(0xA6128ee533f73a1CF116a752a2cf65e20134F1D0, "Mock Tesla", "tTSLA", 343_690000);
        l[4] = Listing(0x4e297D91F5622c129fE926b197795B5d3124316C, "Mock Amazon", "tAMZN", 260_210000);
        l[5] = Listing(0xc9e364b45DEb73de694c7d97eF189A99013029dB, "Mock Alphabet", "tGOOGL", 282_570000);
        l[6] = Listing(0xC382598902b4bfBE61aC085EF3c7334EDb6917BB, "Mock Meta", "tMETA", 605_080000);
        l[7] = Listing(0x6a915806B8CE8545C4701CC041B1077Db5274f48, "Mock SPDR S&P 500", "tSPY", 733_000000);
        l[8] = Listing(0xadBdd7e70f38048bEE1Ca1FBa5a1A73f6DD36AEC, "Mock Netflix", "tNFLX", 65_560000);
        l[9] = Listing(0x95154926e13D5585874483ee7b25Cbe6D226D30F, "Mock AMD", "tAMD", 404_400000);
        l[10] = Listing(0x5F17C5090dE9A5A2FeB5270ac3F9078D3530C744, "Mock JPMorgan", "tJPM", 337_340000);
        l[11] = Listing(0x70076eDE3b4994ABB85ffD36322d563aCdEEEc74, "Mock Visa", "tV", 422_590000);
        l[12] = Listing(0x56aAccF719d3648dCA20b41809663dB8ce9cE868, "Mock Walmart", "tWMT", 127_720000);
        l[13] = Listing(0xEf9E358F2B415a5b4D13cfe64fc1936dF0f0275b, "Mock Coca-Cola", "tKO", 95_730000);
        l[14] = Listing(0x6C2e16e5e0E309fB0c0E3468E4613454e92c22dF, "Mock Disney", "tDIS", 117_220000);
        l[15] = Listing(0xd0C2d2f5288F1BD2527207122Df0696B2B6CFe5B, "Mock Oracle", "tORCL", 115_160000);
    }
}
