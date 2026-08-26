// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IDiamondCut} from "../interfaces/IDiamondCut.sol";

library LibDiamond {
    bytes32 internal constant DIAMOND_STORAGE_POSITION =
        keccak256("care.academic.evaluation.diamond.storage.v1");

    error NotContractOwner();
    error InvalidFacet();
    error SelectorAlreadyExists(bytes4 selector);
    error SelectorDoesNotExist(bytes4 selector);
    error ReplaceWithSameFacet(bytes4 selector);
    error InitializationFailed();

    struct DiamondStorage {
        mapping(bytes4 selector => address facet) selectorToFacet;
        mapping(address facet => bytes4[] selectors) facetSelectors;
        mapping(bytes4 selector => uint256 positionPlusOne) selectorPosition;
        address[] facetAddresses;
        mapping(address facet => uint256 positionPlusOne) facetAddressPosition;
        address contractOwner;
    }

    function diamondStorage() internal pure returns (DiamondStorage storage ds) {
        bytes32 position = DIAMOND_STORAGE_POSITION;
        assembly ("memory-safe") {
            ds.slot := position
        }
    }

    function setContractOwner(address newOwner) internal {
        diamondStorage().contractOwner = newOwner;
    }

    function enforceIsContractOwner() internal view {
        if (msg.sender != diamondStorage().contractOwner) {
            revert NotContractOwner();
        }
    }

    function addFunctions(address facet, bytes4[] memory selectors) internal {
        if (facet == address(0) || facet.code.length == 0) revert InvalidFacet();

        DiamondStorage storage ds = diamondStorage();
        _ensureFacetAddress(ds, facet);

        for (uint256 i; i < selectors.length; ++i) {
            bytes4 selector = selectors[i];
            if (ds.selectorToFacet[selector] != address(0)) {
                revert SelectorAlreadyExists(selector);
            }

            ds.selectorToFacet[selector] = facet;
            ds.facetSelectors[facet].push(selector);
            ds.selectorPosition[selector] = ds.facetSelectors[facet].length;
        }
    }

    function replaceFunctions(address facet, bytes4[] memory selectors) internal {
        if (facet == address(0) || facet.code.length == 0) revert InvalidFacet();

        DiamondStorage storage ds = diamondStorage();
        _ensureFacetAddress(ds, facet);

        for (uint256 i; i < selectors.length; ++i) {
            bytes4 selector = selectors[i];
            address oldFacet = ds.selectorToFacet[selector];
            if (oldFacet == address(0)) revert SelectorDoesNotExist(selector);
            if (oldFacet == facet) revert ReplaceWithSameFacet(selector);

            _removeSelectorFromFacet(ds, oldFacet, selector);
            ds.selectorToFacet[selector] = facet;
            ds.facetSelectors[facet].push(selector);
            ds.selectorPosition[selector] = ds.facetSelectors[facet].length;
        }
    }

    function removeFunctions(bytes4[] memory selectors) internal {
        DiamondStorage storage ds = diamondStorage();

        for (uint256 i; i < selectors.length; ++i) {
            bytes4 selector = selectors[i];
            address oldFacet = ds.selectorToFacet[selector];
            if (oldFacet == address(0)) revert SelectorDoesNotExist(selector);

            _removeSelectorFromFacet(ds, oldFacet, selector);
            delete ds.selectorToFacet[selector];
            delete ds.selectorPosition[selector];
        }
    }

    function initializeDiamondCut(address init, bytes memory initCalldata) internal {
        if (init == address(0)) {
            if (initCalldata.length != 0) revert InitializationFailed();
            return;
        }

        (bool ok, bytes memory reason) = init.delegatecall(initCalldata);
        if (!ok) {
            if (reason.length == 0) revert InitializationFailed();
            assembly ("memory-safe") {
                revert(add(reason, 0x20), mload(reason))
            }
        }
    }

    function _ensureFacetAddress(
        DiamondStorage storage ds,
        address facet
    ) private {
        if (ds.facetAddressPosition[facet] != 0) return;

        ds.facetAddresses.push(facet);
        ds.facetAddressPosition[facet] = ds.facetAddresses.length;
    }

    function _removeSelectorFromFacet(
        DiamondStorage storage ds,
        address facet,
        bytes4 selector
    ) private {
        uint256 positionPlusOne = ds.selectorPosition[selector];
        if (positionPlusOne == 0) revert SelectorDoesNotExist(selector);

        bytes4[] storage selectors = ds.facetSelectors[facet];
        uint256 index = positionPlusOne - 1;
        uint256 lastIndex = selectors.length - 1;

        if (index != lastIndex) {
            bytes4 lastSelector = selectors[lastIndex];
            selectors[index] = lastSelector;
            ds.selectorPosition[lastSelector] = index + 1;
        }

        selectors.pop();
        delete ds.selectorPosition[selector];

        if (selectors.length == 0) {
            _removeFacetAddress(ds, facet);
        }
    }

    function _removeFacetAddress(
        DiamondStorage storage ds,
        address facet
    ) private {
        uint256 positionPlusOne = ds.facetAddressPosition[facet];
        if (positionPlusOne == 0) return;

        uint256 index = positionPlusOne - 1;
        uint256 lastIndex = ds.facetAddresses.length - 1;

        if (index != lastIndex) {
            address lastFacet = ds.facetAddresses[lastIndex];
            ds.facetAddresses[index] = lastFacet;
            ds.facetAddressPosition[lastFacet] = index + 1;
        }

        ds.facetAddresses.pop();
        delete ds.facetAddressPosition[facet];
    }
}
