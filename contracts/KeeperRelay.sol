// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {RecurringBuy, ISpendPermissionManager} from "./RecurringBuy.sol";

/// @title KeeperRelay
/// @notice The `executor` that Inphinity's recurring-buy plans name. Plans live for months, so they name this contract
/// instead of a key: the owner can add and remove the keys (operators) allowed to trigger buys through it, and a
/// leaked or rotated keeper key is removed without touching any plan (DECISIONS §50).
///
/// It can only call RecurringBuy's three trigger functions, so an operator (or a thief of its key) can do no more than
/// run buys that are already due, for the amounts their owners set, into their owners' wallets, at a moment of its
/// choosing within the period. Keeper fees paid to this contract (if plans carry one) can be withdrawn by the owner.
contract KeeperRelay {
    using SafeERC20 for IERC20;

    RecurringBuy public immutable target;
    address public owner;
    address public pendingOwner;
    mapping(address => bool) public isOperator;

    event OperatorSet(address indexed operator, bool allowed);
    event OwnershipTransferStarted(address indexed from, address indexed to);
    event OwnershipTransferred(address indexed from, address indexed to);

    error NotOwner();
    error NotOperator();
    error ZeroAddress();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyOperator() {
        if (!isOperator[msg.sender]) revert NotOperator();
        _;
    }

    constructor(RecurringBuy target_, address owner_, address operator_) {
        if (address(target_) == address(0) || owner_ == address(0)) revert ZeroAddress();
        target = target_;
        owner = owner_;
        emit OwnershipTransferred(address(0), owner_);
        if (operator_ != address(0)) {
            isOperator[operator_] = true;
            emit OperatorSet(operator_, true);
        }
    }

    // ── Triggers (operators only) ────────────────────────────────────────────────────────────────────────────────

    function buyPlan(uint256 id, uint256 minShares) external onlyOperator returns (uint256) {
        return target.buyPlan(id, minShares);
    }

    function buyWithPermission(
        ISpendPermissionManager.SpendPermission calldata p,
        bytes calldata signature,
        uint256 minShares
    ) external onlyOperator returns (uint256) {
        return target.buyWithPermission(p, signature, minShares);
    }

    function closeUnderApproved(address planOwner) external onlyOperator {
        target.closeUnderApproved(planOwner);
    }

    // ── Owner ────────────────────────────────────────────────────────────────────────────────────────────────────

    function setOperator(address operator, bool allowed) external onlyOwner {
        if (operator == address(0)) revert ZeroAddress();
        isOperator[operator] = allowed;
        emit OperatorSet(operator, allowed);
    }

    /// @notice Withdraws keeper fees (or anything sent here by mistake).
    function sweep(IERC20 token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        token.safeTransfer(to, amount);
    }

    /// @notice Two steps, so a typo can't lose the relay: the new owner must accept.
    function transferOwnership(address to) external onlyOwner {
        pendingOwner = to;
        emit OwnershipTransferStarted(owner, to);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotOwner();
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }
}
