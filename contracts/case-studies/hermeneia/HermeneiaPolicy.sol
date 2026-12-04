// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

/// @notice Global application policy, co-located with the stable entry point in all profiles.
/// @dev Shared datasets are NOT stored here. Same policy code for all routing comparisons.
abstract contract HermeneiaPolicy {
    error UnauthorizedPolicy();
    error InvalidPolicy();
    address private immutable _policyAdministrator;
    address public signer;
    address private _feeReceiver;
    uint256 private _feeBps;

    event PolicyChanged(address indexed signer, address indexed feeReceiver, uint256 feeBps);

    constructor(address admin, address signer_, address receiver, uint256 bps) {
        if (admin == address(0)) revert InvalidPolicy();
        _policyAdministrator = admin;
        _setPolicy(signer_, receiver, bps);
    }

    function setPolicy(address signer_, address receiver, uint256 bps) external {
        if (msg.sender != _policyAdministrator) revert UnauthorizedPolicy();
        _setPolicy(signer_, receiver, bps);
    }

    function marketplaceFee() external view returns (address, uint256) { return (_feeReceiver, _feeBps); }

    function _setPolicy(address signer_, address receiver, uint256 bps) private {
        if (signer_ == address(0) || receiver == address(0) || bps > 10_000) revert InvalidPolicy();
        signer = signer_;
        _feeReceiver = receiver;
        _feeBps = bps;
        emit PolicyChanged(signer_, receiver, bps);
    }
}

interface IHermeneiaEntry {
    function administrator() external view returns (address);
    function signer() external view returns (address);
    function marketplaceFee() external view returns (address, uint256);
    function observationHub() external view returns (address);
}
