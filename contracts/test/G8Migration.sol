// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {RuntimeKernel} from "../care/RuntimeKernel.sol";

/// @dev Small enumerable dataset for controlled migration experiments, not a
/// migration implementation for arbitrary mappings or the G6 applications.
abstract contract G8Dataset {
    error WrongWriter();
    error Frozen();
    error BadMigration();
    address public immutable writer;
    uint8 public immutable role; // 0: shared replay registry; 1: service totals
    bool public frozen;
    bytes32[] private _keys;
    mapping(bytes32 => bool) public exists;

    constructor(address writer_, uint8 role_, bool frozen_) {
        require(writer_.code.length != 0 && role_ < 2);
        writer = writer_; role = role_; frozen = frozen_;
    }
    modifier onlyWriter() { if (msg.sender != writer) revert WrongWriter(); _; }
    function count() external view returns (uint256) { return _keys.length; }
    function keyAt(uint256 i) external view returns (bytes32) { return _keys[i]; }
    function schema() external pure virtual returns (uint256);
    function read(bytes32 key) public view virtual returns (uint256);
    function _store(bytes32 key, uint256 value) internal virtual;
    function _write(bytes32 key, uint256 value) internal {
        if (!exists[key]) { exists[key] = true; _keys.push(key); }
        _store(key, value);
    }
    function put(bytes32 key, uint256 value) external onlyWriter {
        if (frozen) revert Frozen();
        _write(key, value);
    }
    function setFrozen(bool value) external onlyWriter { frozen = value; }
}

contract G8DatasetV1 is G8Dataset {
    mapping(bytes32 => uint256) private _values;
    constructor(address writer_, uint8 role_) G8Dataset(writer_, role_, false) {}
    function schema() external pure override returns (uint256) { return 1; }
    function read(bytes32 key) public view override returns (uint256) { return _values[key]; }
    function _store(bytes32 key, uint256 value) internal override { _values[key] = value; }
}

contract G8DatasetV2 is G8Dataset {
    struct Record { uint256 scaled; bool imported; }
    mapping(bytes32 => Record) private _records;
    G8Dataset public immutable source;
    uint256 public cursor;
    constructor(address writer_, uint8 role_, G8Dataset source_) G8Dataset(writer_, role_, true) {
        if (source_.writer() != writer_ || source_.role() != role_ || source_.schema() != 1) revert BadMigration();
        source = source_;
    }
    function schema() external pure override returns (uint256) { return 2; }
    function read(bytes32 key) public view override returns (uint256) { return _records[key].scaled / 100; }
    function raw(bytes32 key) external view returns (uint256, bool) { Record memory r = _records[key]; return (r.scaled, r.imported); }
    function _store(bytes32 key, uint256 value) internal override { _records[key].scaled = value * 100; }
    function copy(uint256 maxItems) external onlyWriter {
        if (!frozen || !source.frozen() || maxItems == 0 || maxItems > 100) revert BadMigration();
        uint256 end = source.count();
        uint256 remaining = end - cursor;
        if (maxItems < remaining) end = cursor + maxItems;
        while (cursor < end) {
            bytes32 key = source.keyAt(cursor);
            uint256 value = source.read(key);
            _write(key, value);
            _records[key].imported = true;
            if (read(key) != value) revert BadMigration();
            ++cursor;
        }
    }
}

/// @notice Application-specific coordinator; stable RK address and separate
/// SS/SA/OH remain. Only one migration at a time; all fixture writes pause.
/// @dev Trusted administrator/candidate code, no generic migration proof.
contract G8MigrationKernel is RuntimeKernel {
    error InvalidOwner();
    error MigrationPending();
    error NoMigration();
    error IncompleteMigration();
    G8Dataset[2] public owners;
    G8DatasetV2 public pending;
    uint8 public pendingRole;
    event MigrationStarted(uint8 indexed role, address indexed source, address indexed target);
    event MigrationEnded(uint8 indexed role, address indexed target, bool committed);

    constructor(address admin) RuntimeKernel(admin) {}
    function initialize(G8Dataset ss, G8Dataset sa) external onlyAdministrator {
        if (address(owners[0]) != address(0) || ss.writer() != address(this) || sa.writer() != address(this) ||
            ss.role() != 0 || sa.role() != 1 || ss.schema() != 1 || sa.schema() != 1 || ss.frozen() || sa.frozen()) revert InvalidOwner();
        owners[0] = ss; owners[1] = sa;
    }
    function begin(uint8 role, G8DatasetV2 target) external onlyAdministrator {
        if (address(pending) != address(0)) revert MigrationPending();
        if (role >= 2 || target.writer() != address(this) || target.role() != role || target.schema() != 2 ||
            address(target.source()) != address(owners[role]) || !target.frozen() || target.cursor() != 0 || target.count() != 0) revert InvalidOwner();
        owners[role].setFrozen(true);
        pendingRole = role; pending = target;
        emit MigrationStarted(role, address(owners[role]), address(target));
    }
    function copy(uint256 maxItems) external onlyAdministrator {
        if (address(pending) == address(0)) revert NoMigration();
        pending.copy(maxItems);
    }
    function finish(bool commit) external onlyAdministrator {
        G8DatasetV2 target = pending;
        if (address(target) == address(0)) revert NoMigration();
        uint8 role = pendingRole;
        G8Dataset old = owners[role];
        if (commit) {
            if (target.cursor() != old.count() || target.count() != old.count()) revert IncompleteMigration();
            owners[role] = target;
            target.setFrozen(false);
            // Old owner remains frozen; never restore a stale data pointer.
        } else {
            old.setFrozen(false);
            // Partial candidate stays frozen and cannot be re-used by begin.
        }
        delete pending;
        delete pendingRole;
        emit MigrationEnded(role, address(target), commit);
    }
}

contract G8Workflow {
    error MigrationInProgress();
    error Replay();
    error InvalidAmount();
    function applyCredit(bytes32 nonce, uint256 amount) external returns (uint256 total) {
        G8MigrationKernel k = G8MigrationKernel(payable(address(this)));
        if (address(k.pending()) != address(0)) revert MigrationInProgress();
        // Bounded logical units, identical for both schemas; prevents scaling overflow.
        if (amount == 0 || amount > type(uint128).max) revert InvalidAmount();
        G8Dataset ss = k.owners(0);
        G8Dataset sa = k.owners(1);
        if (ss.exists(nonce)) revert Replay();
        bytes32 account = bytes32(uint256(uint160(msg.sender)));
        total = sa.read(account) + amount;
        if (total > type(uint128).max) revert InvalidAmount();
        ss.put(nonce, 1);
        sa.put(account, total);
    }
}

/// @notice Compatible alternative implementation with an additional read-only marker.
contract G8WorkflowV2 is G8Workflow {
    function version() external pure returns (uint256) { return 2; }
}
