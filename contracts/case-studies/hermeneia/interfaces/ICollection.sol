// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

interface ICollection {
    function mint(
        address account,
        uint256 id,
        uint256 amount
    ) external;

    function mintBatch(
        address account,
        uint256[] memory ids,
        uint256[] memory amounts
    ) external;

    function owner() external view returns (address);

    function metadataFrozen() external view returns (bool);

    function migrateBaseUri(string calldata newMintBaseUri) external;

    function getRuntimeKernel() external view returns (address);
}
