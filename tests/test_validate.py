"""A test for every rule of the validator."""

import re

import pytest

from mapcan.docmodel import build_view
from mapcan.validate import RULES, validate_file

from .conftest import DATA, REFERENCE, codes, one_bus, run

OK_SIGNAL = """
        - name: f
          canopen: pdo_tx1
          length: 8
          cycle_ms: 100
          signals:
            - {name: a, encoding: number, description: x, byte: 0, byte_length: 1}
"""


def test_reference_map_is_clean():
    res, report = validate_file(REFERENCE)
    assert res.map is not None
    assert report.errors == 0, [d.format() for d in report.diagnostics]
    assert report.warnings == 0, [d.format() for d in report.diagnostics]


def test_minimal_ok():
    assert codes(one_bus(OK_SIGNAL)) <= {"missing-description"}


# --------------------------------------------------------------- syntax


def test_yaml_syntax_error_has_line():
    _, rep = run("mapcan: 2\ndocument: [\n")
    d = rep.diagnostics[0]
    assert d.code == "yaml" and d.line is not None


def test_duplicate_key():
    _, rep = run(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - name: a
              encoding: enum
              byte: 0
              byte_length: 1
              values:
                0: A
                0: B
    """))
    assert "yaml" in rep.codes()


def _yaml_diag(text: str):
    _, rep = run(text)
    return next(d for d in rep.diagnostics if d.code in ("yaml", "schema"))


def test_yaml_dash_without_space_points_to_culprit():
    """"-name:" without a space: the message and line are at the culprit, not at the next item."""
    d = _yaml_diag(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            -ndsj:
              fdjopskd
            - {name: a, encoding: number, byte: 0, byte_length: 1}
    """))
    assert d.code == "yaml" and "space after '-'" in d.message and "- ndsj:" in d.message
    assert d.line == 18


@pytest.mark.parametrize("text, words", [
    ("a: b: c\n", "quote a value"),
    ("a:\n\tb: 1\n", "tab character"),
    ("a:\n  b: 1\n c: 2\n", "bad indentation"),
    ("a: [1, 2\nb: 3\n", "'[' opened on line 1"),
    ("a: {x: 1\nb: 3\n", "'{' opened on line 1"),
    ('a: "x\nb: 1\n', "quote opened on line 1"),
])
def test_yaml_error_hints(text, words):
    assert words in _yaml_diag(text).message


def test_schema_dash_hints():
    d = _yaml_diag(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            -ndsj: x
    """))
    assert d.code == "schema" and "space after '-'" in d.message
    d = _yaml_diag(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - name: a
              encoding: number
              byte: 0
              byte_length: 1
              -ndsj: x
    """))
    assert "unknown field '-ndsj'" in d.message and "space after '-'" in d.message


def test_schema_missing_field_and_unknown_field():
    _, rep = run(one_bus("""
        - canopen: pdo_tx1
          colour: red
    """))
    msgs = " ".join(d.message for d in rep.diagnostics if d.code == "schema")
    assert "name" in msgs and "colour" in msgs


def test_schema_bad_enum_value_points_to_line():
    text = one_bus("""
        - name: f
          type: pdo_tx9
          length: 8
    """)
    _, rep = run(text)
    d = next(d for d in rep.diagnostics if d.code == "schema")
    assert text.splitlines()[d.line - 1].strip() == "type: pdo_tx9"


def test_number_comma():
    text = one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: v, encoding: number, description: x, byte: 0, byte_length: 1, factor: "0,1"}
    """)
    _, rep = run(text)
    d = next(d for d in rep.diagnostics if d.code == "number-comma")
    assert d.level == "error" and "0.1" in d.message
    assert "factor" in text.splitlines()[d.line - 1]


def test_number_cyrillic_x():
    assert "number-cyrillic-x" in codes(one_bus("""
        - name: f
          id: 0х196
          length: 8
    """))


def test_number_quoted_hex():
    assert "number-quoted" in codes(one_bus("""
        - name: f
          id: "0x1A1"
          length: 8
    """))


# --------------------------------------------------------------- names


def test_invalid_identifier():
    assert "invalid-identifier" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, encoding: enum, description: x, byte: 0, byte_length: 1, values: {0: NO DATA}}
    """))


def test_name_style():
    c = codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: BadName, encoding: enum, description: x, byte: 0, byte_length: 1, values: {0: lower_case}}
    """))
    assert "name-style" in c


def test_name_style_configurable():
    text = one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: BadName, encoding: number, description: x, byte: 0, byte_length: 1}
    """, lint="lint:\n  signal_name: PascalCase\n")
    assert "name-style" not in codes(text)


def test_rule_can_be_disabled():
    text = one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: BadName, encoding: number, description: x, byte: 0, byte_length: 1}
    """, lint="lint:\n  disable: [name-style]\n")
    assert "name-style" not in codes(text)


def test_name_inconsistent():
    _, rep = run(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, encoding: enum, description: x, byte: 0, byte_length: 1, values: {0: NO_DATA, 1: OK}}
            - {name: b, encoding: enum, description: x, byte: 1, byte_length: 1, values: {0: NO DATA}}
    """))
    d = next(d for d in rep.diagnostics if d.code == "name-inconsistent")
    assert "'NO DATA'" in d.message and "'NO_DATA'" in d.message


def test_duplicate_signal_name():
    assert "duplicate-signal-name" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, encoding: number, description: x, byte: 0, byte_length: 1}
            - {name: a, encoding: number, description: x, byte: 1, byte_length: 1}
    """))


def test_duplicate_flag_vs_signal_name():
    """Case 0x1A3: a flag of a bit field is named like a signal of the frame."""
    assert "duplicate-signal-name" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: dc_status, encoding: number, description: x, byte: 0, byte_length: 1}
            - name: errors
              encoding: bitfield
              description: x
              byte: 1
              byte_length: 1
              flags:
                - {bit: 0, name: dc_status}
    """))


def test_duplicate_enum_name():
    assert "duplicate-enum-name" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, encoding: enum, description: x, byte: 0, byte_length: 1, values: {0: OK, 1: OK}}
    """))


# --------------------------------------------------------------- bus


def test_duplicate_can_id():
    assert "duplicate-can-id" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
        - name: g
          id: 0x190
          length: 8
    """))


def test_duplicate_frame_name():
    assert "duplicate-frame-name" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
        - name: f
          canopen: pdo_tx2
          length: 8
    """))


def test_duplicate_device_and_node():
    extra = "      - name: dev\n        node_id: 0x10\n"
    c = codes(one_bus(OK_SIGNAL, devices_extra=extra))
    assert {"duplicate-device-name", "duplicate-node-id"} <= c


def test_duplicate_bus_name():
    text = one_bus(OK_SIGNAL) + "  - name: bus\n    title: Вторая\n    protocol: can\n"
    _, report = run(text)
    d = next(d for d in report.diagnostics if d.code == "duplicate-bus-name")
    assert d.node == ["buses", 1, "name"]


def test_node_id_range():
    text = one_bus(OK_SIGNAL).replace("node_id: 0x10", "node_id: 0")
    assert "node-id-range" in codes(text)


def test_frame_id_missing():
    assert "frame-id-missing" in codes(one_bus("""
        - name: f
          length: 8
    """))
    text = one_bus(OK_SIGNAL).replace("        node_id: 0x10\n", "")
    assert "frame-id-missing" in codes(text)


def test_frame_id_missing_points_to_field():
    """The editor highlights the field by the message's path: for a raw frame, the id field."""
    _, rep = run(one_bus("""
        - name: f
          length: 8
    """))
    d = next(d for d in rep.diagnostics if d.code == "frame-id-missing")
    assert d.node[-1] == "id"


def test_can_id_range():
    assert "can-id-range" in codes(one_bus("""
        - name: f
          id: 0x800
          length: 8
    """))


def test_dlc_range():
    assert "dlc-range" in codes(one_bus("""
        - name: f
          id: 0x100
          length: 12
    """))


def test_frame_type_protocol():
    assert "frame-type-protocol" in codes(one_bus("""
        - name: f
          id: 0x100
          canopen: pdo_tx1
          length: 8
    """, protocol="can"))


def test_direction_mismatch():
    assert "direction-mismatch" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          direction: rx
    """))


def test_cycle_rules():
    assert "cycle-unexpected" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          trigger: on_request
          cycle_ms: 10
    """))
    # Every period and on an event
    assert "cycle-unexpected" not in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          trigger: event
          cycle_ms: 10
    """))
    assert "cycle-unexpected" not in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          trigger: on_request
    """))


# --------------------------------------------------------------- layout


def test_signal_out_of_frame():
    assert "signal-out-of-frame" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 2
          signals:
            - {name: a, encoding: number, description: x, byte: 1, byte_length: 2}
    """))


def test_big_endian_out_of_frame_start():
    assert "signal-out-of-frame" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, encoding: number, description: x, start_bit: 0, bit_length: 16, byte_order: big_endian}
    """))


def test_bit_overlap():
    _, rep = run(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, encoding: number, description: x, byte: 0, byte_length: 1}
            - {name: b, encoding: number, description: x, start_bit: 4, bit_length: 8}
    """))
    d = next(d for d in rep.diagnostics if d.code == "bit-overlap")
    assert "bits 4..7" in d.message


def test_mux_signals_do_not_overlap():
    c = codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: sel, encoding: enum, description: x, byte: 0, byte_length: 1, multiplexer: true,
               values: {0: A, 1: B}}
            - {name: a, encoding: number, description: x, byte: 1, byte_length: 1, mux: 0}
            - {name: b, encoding: number, description: x, byte: 1, byte_length: 1, mux: 1}
    """))
    assert "bit-overlap" not in c


def test_mux_overlap_same_value():
    assert "bit-overlap" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: sel, encoding: number, description: x, byte: 0, byte_length: 1, multiplexer: true}
            - {name: a, encoding: number, description: x, byte: 1, byte_length: 1, mux: [0, 1]}
            - {name: b, encoding: number, description: x, byte: 1, byte_length: 1, mux: 1}
    """))


def test_mux_overlap_with_plain_signal():
    assert "bit-overlap" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: sel, encoding: number, description: x, byte: 0, byte_length: 1, multiplexer: true}
            - {name: a, encoding: number, description: x, byte: 1, byte_length: 1, mux: 0}
            - {name: b, encoding: number, description: x, byte: 1, byte_length: 1}
    """))


def test_mux_rules():
    assert "mux-no-selector" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, encoding: number, description: x, byte: 1, byte_length: 1, mux: 0}
    """))
    c = codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: sel, encoding: enum, description: x, start_bit: 0, bit_length: 1, multiplexer: true,
               values: {0: A, 1: B}}
            - {name: sel2, encoding: number, description: x, byte: 2, byte_length: 1, multiplexer: true, mux: 1}
            - {name: a, encoding: number, description: x, byte: 1, byte_length: 1, mux: 2}
            - {name: b, encoding: number, description: x, byte: 3, byte_length: 1, mux: 1}
    """))
    assert {"mux-multiple-selectors", "mux-value-overflow", "mux-selector-muxed"} <= c
    assert "mux-value-unknown" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: sel, encoding: enum, description: x, byte: 0, byte_length: 1, multiplexer: true, values: {0: A}}
            - {name: a, encoding: number, description: x, byte: 1, byte_length: 1, mux: 5}
    """))


def test_enum_overflow():
    assert "enum-overflow" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, encoding: enum, description: x, start_bit: 0, bit_length: 2, values: {4: TOO_BIG}}
    """))
    assert "enum-overflow" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, encoding: enum, description: x, byte: 0, byte_length: 1, values: {-1: NEG}}
    """))


def test_flags_rules():
    c = codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - name: a
              encoding: bitfield
              description: x
              byte: 0
              byte_length: 1
              flags:
                - {bit: 0, name: f0}
                - {bit: 0, name: f1}
                - {bit: 8, name: f2}
    """))
    assert {"flag-overlap", "flag-out-of-field"} <= c
    assert "encoding-field" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, description: x, byte: 0, byte_length: 1, encoding: enum, flags: [{bit: 0, name: f0}]}
    """))


def test_scaled_rules():
    c = codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, encoding: number, description: x, byte: 0, byte_length: 1, factor: 0.1, unit: В,
               min: 0, max: 100}
            - {name: b, encoding: number, description: x, byte: 1, byte_length: 1, factor: 0}
            - {name: c, encoding: number, description: x, byte: 2, byte_length: 1, unit: В, min: 10, max: 5}
    """))
    assert {"range-overflow", "zero-factor", "min-max"} <= c


def test_messages_say_how_to_correct_the_value():
    text = one_bus("""
        - name: f
          id: 0x800
          length: 8
          signals:
            - {name: a, encoding: number, description: x, byte: 0, byte_length: 1, factor: 0}
            - {name: b, encoding: number, description: x, byte: 1, byte_length: 1, min: 10, max: 5}
            - {name: c, encoding: number, description: x, byte: 2, byte_length: 1, min: 2, max: 5, initial: 1}
            - {name: d, encoding: number, description: x, byte: 3, byte_length: 1, min: 2, max: 5, initial: 9}
    """)
    _, report = run(text)
    found = [(d.code, d.path, d.message) for d in report.diagnostics if d.code in (
        "zero-factor", "min-max", "can-id-range", "initial-range")]
    signals = "buses[0].devices[0].frames[0].signals"
    assert sorted(found) == sorted([
        ("can-id-range", "buses[0].devices[0].frames[0].id",
         "CAN ID 0x800 does not fit in 11 bits: enter 0x7FF or less, or set extended: true (29-bit ID)"),
        ("zero-factor", f"{signals}[0].factor",
         "factor cannot be 0: enter a nonzero scale, such as 1 or 0.01"),
        ("min-max", f"{signals}[1].min", "min 10 is greater than max 5: lower min or raise max"),
        ("initial-range", f"{signals}[2].initial", "initial = 1 is less than min: enter 2 or more"),
        ("initial-range", f"{signals}[3].initial", "initial = 9 is greater than max: enter 5 or less"),
    ])


def test_sdo_rules():
    c = codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          sdo:
            - {name: a, command: 0x2B, index: 0x4010, subindex: 1}
            - {name: b, command: 0x2B, index: 0x4010, subindex: 1}
    """))
    assert {"sdo-frame-type", "sdo-duplicate"} <= c


def _sig(extra: str, encoding: str = "number") -> str:
    text = OK_SIGNAL.replace("byte_length: 1}", "byte_length: 1, " + extra + "}")
    return one_bus(text.replace("encoding: number", f"encoding: {encoding}"))


@pytest.mark.parametrize("name", ["default", "class", "unsigned", "pack", "DLC"])
def test_reserved_identifier_signal(name):
    assert "reserved-identifier" in codes(one_bus(OK_SIGNAL.replace("name: a,", f"name: {name},")))


def test_reserved_identifier_value():
    assert "reserved-identifier" in codes(_sig("values: {0: None, 1: OK}", "enum"))
    assert "reserved-identifier" not in codes(_sig("values: {0: NONE, 1: OK}", "enum"))


def test_name_collision():
    assert "name-collision" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: speed, encoding: number, description: x, byte: 0, byte_length: 1}
            - {name: Speed, encoding: number, description: x, byte: 1, byte_length: 1}
    """, lint="lint:\n  signal_name: any\n"))
    assert "name-collision" in codes(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: speed, encoding: number, description: x, byte: 0, byte_length: 1, factor: 0.1, unit: km/h}
            - {name: speed_phys, encoding: number, description: x, byte: 1, byte_length: 1}
    """))
    assert "name-collision" in codes(_sig("values: {0: OK, 1: Ok}", "enum"))
    assert "name-collision" in codes(one_bus(OK_SIGNAL + OK_SIGNAL.replace("name: f", "name: F")
                                             .replace("pdo_tx1", "pdo_tx2"), lint="lint:\n  frame_name: any\n"))


def test_canopen_dlc():
    heartbeat = OK_SIGNAL.replace("pdo_tx1", "heartbeat")
    assert "canopen-dlc" in codes(one_bus(heartbeat))
    assert "canopen-dlc" not in codes(one_bus(heartbeat.replace("length: 8", "length: 1")))
    assert "canopen-dlc" not in codes(one_bus(OK_SIGNAL.replace("          canopen: pdo_tx1\n", "")
                                              + "          id: 0x701\n"))


def test_dlc_missing():
    no_dlc = OK_SIGNAL.replace("          length: 8\n", "")
    assert "dlc-missing" in codes(one_bus(no_dlc))
    # A CANopen service frame: its length is from CiA 301
    res, rep = run(one_bus(no_dlc.replace("pdo_tx1", "heartbeat")))
    assert "dlc-missing" not in rep.codes() and res.map.buses[0].devices[0].frames[0].length == 1


def test_bitrate_nonstandard():
    text = one_bus(OK_SIGNAL).replace("    protocol: canopen\n", "    protocol: canopen\n    bitrate: RATE\n")
    assert "bitrate-nonstandard" in codes(text.replace("RATE", "300000"))
    assert "bitrate-nonstandard" not in codes(text.replace("RATE", "250000"))


def test_bus_load():
    text = one_bus(OK_SIGNAL.replace("cycle_ms: 100", "cycle_ms: CYCLE")).replace(
        "    protocol: canopen\n", "    protocol: canopen\n    bitrate: 125000\n")
    # 8 bytes, 11-bit ID: up to 135 bits → 1 ms at 125 kbit/s ≈ 108 %
    assert "bus-load" in codes(text.replace("CYCLE", "1"))
    assert "bus-load" not in codes(text.replace("CYCLE", "10"))
    fd = text.replace("    bitrate: 125000\n", "    bitrate: 125000\n    fd: true\n")
    assert "bus-load" not in codes(fd.replace("CYCLE", "1"))
    # A frame sent on an event counts at its minimum interval (the worst case), without one not at all
    ind = re.search(r"\n( *)cycle_ms: CYCLE", text)[1]
    event = text.replace("cycle_ms: CYCLE", "trigger: event")
    assert "bus-load" not in codes(event)
    assert "bus-load" in codes(event.replace("trigger: event", f"trigger: event\n{ind}inhibit_ms: 1"))
    both = f"cycle_ms: 100\n{ind}trigger: event\n{ind}inhibit_ms: 0.5"
    assert "bus-load" in codes(text.replace("cycle_ms: CYCLE", both))


def test_bus_load_text():
    """#131: the load shown by the bus in the editors' trees; "≥" when frames without a period are not counted."""
    from mapcan.validate import bus_load_text

    def load(frames: str, bitrate: str = "    bitrate: 125000\n") -> str:
        text = one_bus(frames).replace("    protocol: canopen\n", "    protocol: canopen\n" + bitrate)
        return bus_load_text(run(text)[0].map.buses[0])

    # 8 bytes, 11-bit ID: up to 135 bits at 125 kbit/s
    assert load(OK_SIGNAL.replace("cycle_ms: 100", "cycle_ms: 1")) == "108%"
    assert load(OK_SIGNAL) == "1.1%"
    assert load(OK_SIGNAL, bitrate="") == ""
    on_request = OK_SIGNAL.replace("cycle_ms: 100", "trigger: on_request")
    # no frame counted: nothing rather than "≥0%"
    assert load(on_request) == ""
    assert load(OK_SIGNAL.replace("cycle_ms: 100", "cycle_ms: 10")
                + on_request.replace("name: f", "name: g").replace("pdo_tx1", "pdo_tx2")) == "≥11%"


def test_bus_load_note():
    """The tooltip of the bus load: what the number is, and why there is none."""
    from mapcan.validate import bus_load_note

    def note(frames: str, bitrate: str = "    bitrate: 125000\n") -> str:
        text = one_bus(frames).replace("    protocol: canopen\n", "    protocol: canopen\n" + bitrate)
        return bus_load_note(run(text)[0].map.buses[0])

    assert note(OK_SIGNAL).startswith("Estimated bus load: 1.1%\n")
    assert "At least" not in note(OK_SIGNAL)
    assert note(OK_SIGNAL, bitrate="") == "Set the bitrate of the bus to estimate its load."
    on_request = OK_SIGNAL.replace("cycle_ms: 100", "trigger: on_request")
    assert note(on_request) == "Bus load unknown: no frame has a cycle or a minimum interval."
    both = OK_SIGNAL + on_request.replace("name: f", "name: g").replace("pdo_tx1", "pdo_tx2")
    assert "At least: 1 of 2 frames are counted" in note(both)


def test_invalid_in_range():
    assert "invalid-in-range" in codes(_sig("factor: 0.5, unit: V, min: 0, max: 200, invalid_raw: 0xFF", "number"))
    assert "invalid-in-range" not in codes(_sig("factor: 0.5, unit: V, min: 0, max: 100, invalid_raw: 0xFF", "number"))


def test_invalid_raw_as_bits_of_a_signed_signal():
    # 0xFF of a signed byte is its bits, the value -1 (#148); a value wider than the signal is still an error
    assert "invalid-overflow" not in codes(_sig("representation: twos_complement, invalid_raw: [0xFF, 0x80..0x8F]"))
    assert "invalid-overflow" not in codes(_sig("representation: twos_complement, invalid_raw: -1"))
    assert "invalid-overflow" in codes(_sig("representation: twos_complement, invalid_raw: 0x1FF"))


def test_missing_unit():
    assert "missing-unit" in codes(_sig("factor: 0.1", "number"))
    assert "missing-unit" not in codes(_sig("factor: 0.1, unit: V", "number"))


@pytest.mark.parametrize(("extra", "encoding"), [
    ("factor: 0.1", "enum"), ("offset: -40", "enum"), ("unit: V", "enum"), ("min: 0", "bitfield"),
    ("values: {0: OFF}", "number"), ("representation: float", "enum"), ("invalid_raw: 0xFF", "bytes"),
    ("initial: 1", "bitfield"), ("charset: ascii", "number"), ("representation: float, invalid_raw: 0xFF", "number"),
    ("terminator: 0", "bytes"), ("representation: twos_complement, values: {-1: NEG}", "enum"),
    ("invalid_raw: 0xFF", "enum"),
])
def test_encoding_field_rejected(extra, encoding):
    assert "encoding-field" in codes(_sig(extra, encoding))


@pytest.mark.parametrize(("extra", "encoding"), [
    ("unit: ms, min: 0, max: 100", "number"), ("values: {0: OFF, 1: ON}", "enum"),
    ("factor: 0.5, representation: float", "number"), ("values: {0: OFF, 0xFF: NO_DATA}, value_format: hex", "enum"),
    ("invalid_raw: 0xFF", "number"), ("charset: ascii, terminator: 0", "bytes"),
])
def test_encoding_field_allowed(extra, encoding):
    assert "encoding-field" not in codes(_sig(extra, encoding))


def test_no_receivers_and_duplicate_short():
    extra = "      - name: vcu\n        node_id: 0x20\n        short: DEV\n"
    text = one_bus(OK_SIGNAL, devices_extra=extra).replace("        node_id: 0x10\n",
                                                           "        node_id: 0x10\n        short: DEV\n")
    c = codes(text)
    assert {"no-receivers", "duplicate-short"} <= c
    assert "no-receivers" not in codes(text.replace("cycle_ms: 100", "cycle_ms: 100\n          receivers: [vcu]"))


def test_history_version():
    text = one_bus(OK_SIGNAL).replace("  title: Тест\n", "  title: Тест\n  version: '1.1'\n  history:\n"
                                                      "    - {version: '{}', changes: [x]}\n")
    assert "history-version" in codes(text.replace("'{}'", "'1.0'"))
    assert "history-version" not in codes(text.replace("'{}'", "'1.1'"))


def test_version_and_date_from_history():
    """With a history the document's version and date are those of its latest entry; written the same, a warning."""
    history = ("  history:\n    - {version: '1.2', date: 2026-01-02, changes: [x]}\n"
               "    - {version: '1.1', changes: [y]}\n")
    title = "  title: Тест\n"
    text = one_bus(OK_SIGNAL).replace(title, title + history)
    res, rep = run(text)
    assert (res.map.document.version, str(res.map.document.date)) == ("1.2", "2026-01-02")
    assert not {"history-version", "version-redundant", "version-format"} & rep.codes()
    rep = run(text.replace(title, title + "  version: '1.2'\n  date: 2026-01-02\n"))[1]
    assert [d.path for d in rep.diagnostics if d.code == "version-redundant"] == ["document.version", "document.date"]
    rep = run(text.replace(title, title + "  date: 2026-01-01\n"))[1]
    assert [d.code for d in rep.diagnostics if d.path == "document.date"] == ["history-version"]
    # Without a history the document's own fields, as before
    assert run(one_bus(OK_SIGNAL))[0].map.document.version == "0.1"


def test_migrate_removes_version_repeated_from_history():
    from mapcan.web.yamlops import migrate_text

    title = "  title: Тест\n"
    text = one_bus(OK_SIGNAL).replace(title, title + "  version: '1.2'\n  date: 2026-01-02\n"
                                      "  history:\n    - version: '1.2'\n      date: 2026-01-02\n")
    new = migrate_text(text)
    assert new.count("version: '1.2'") == 1 and new.count("2026-01-02") == 1
    assert "version-redundant" not in codes(new)
    # A different version is the author's to resolve
    assert "  version: '1.3'" in migrate_text(text.replace("  version: '1.2'\n  date", "  version: '1.3'\n  date"))


def test_info_rules():
    _, rep = run(one_bus("""
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: a, encoding: number, byte: 0, byte_length: 1}
        - name: g
          canopen: pdo_tx2
          length: 8
    """))
    infos = {d.code for d in rep.diagnostics if d.level == "info"}
    assert {"missing-description", "empty-frame"} <= infos


# --------------------------------------------------------------- file with errors


def test_bad_map_finds_all_problems():
    _, rep = validate_file(DATA / "invalid_map.yaml")
    expected = {
        "number-comma", "number-cyrillic-x", "invalid-identifier", "signal-out-of-frame",
        "bit-overlap", "enum-overflow", "name-inconsistent", "duplicate-signal-name",
        "flag-out-of-field", "name-style", "duplicate-can-id", "cycle-unexpected", "mux-no-selector",
    }
    assert expected <= rep.codes()
    assert all(d.line is not None for d in rep.diagnostics)


def test_legacy_map_rejected():
    """The old format does not pass the schema rather than being accepted silently."""
    _, rep = validate_file(DATA / "legacy.yaml")
    assert rep.errors > 0


def test_signed_code():
    def sig(extra: str) -> str:
        return one_bus(OK_SIGNAL.replace("byte_length: 1}", "byte_length: 1, " + extra + "}"))

    assert "signed-code" not in codes(sig("representation: twos_complement"))
    assert "signed-code" in codes(sig("representation: sign_magnitude"))
    assert "signed-code" in codes(sig("representation: ones_complement"))
    res, _ = run(sig("representation: ones_complement"))
    enc = build_view(res.map)["buses"][0]["devices"][0]["frames"][0]["signals"][0]["encoding"]
    assert enc[-1].endswith("обратный код")


@pytest.mark.parametrize("code", sorted(RULES))
def test_every_rule_documented(code):
    level, desc = RULES[code]
    assert level in {"error", "warning", "info"} and desc


# Maps, not the files they include (part_of): those are checked with their map
@pytest.mark.parametrize("path", [p for p in sorted((DATA.parent.parent / "examples").rglob("*.yaml"))
                                  if re.search(r"^mapcan\s*:", p.read_text(encoding="utf-8"), re.MULTILINE)
                                  and not re.search(r"^part_of\s*:", p.read_text(encoding="utf-8"), re.MULTILINE)],
                         ids=lambda p: p.relative_to(DATA.parent.parent / "examples").as_posix())
def test_examples_are_clean(path):
    res, rep = validate_file(path)
    assert res.map is not None and rep.errors == 0 and rep.warnings == 0, [d.format() for d in rep.diagnostics]


def test_format_key_required():
    """The format version key is required; the former key canmap is no longer accepted."""
    res, _ = run(REFERENCE.read_text(encoding="utf-8").replace("mapcan: 2", "canmap: 1"))
    assert res.map is None


@pytest.mark.parametrize(("old", "new"), [("  language: ru\n", ""), ("    protocol: canopen\n", "")])
def test_language_and_protocol_required(old, new):
    res, _ = run(one_bus(OK_SIGNAL).replace(old, new, 1))
    assert res.map is None


def test_missing_title():
    text = one_bus(OK_SIGNAL).replace("    title: Шина\n", "").replace("        title: Устройство\n", "")
    _, report = run(text)
    found = [(d.level, tuple(d.node)) for d in report.diagnostics if d.code == "missing-title"]
    assert found == [("info", ("buses", 0, "title")), ("info", ("buses", 0, "devices", 0, "title"))]


def test_signed_code_range():
    # In ones' complement and sign-magnitude zero has two forms: −128 cannot be expressed in 8 bits
    text = one_bus(OK_SIGNAL.replace("byte_length: 1}", "byte_length: 1, representation: CODE,"
                                     " values: {-128: MIN}}").replace("encoding: number", "encoding: enum"))
    assert "enum-overflow" in codes(text.replace("CODE", "ones_complement"))
    assert "enum-overflow" in codes(text.replace("CODE", "sign_magnitude"))
    assert "enum-overflow" not in codes(text.replace("CODE", "twos_complement"))


def test_brs_without_fd():
    frame_brs = one_bus(OK_SIGNAL.replace("          length: 8\n", "          length: 8\n          brs: true\n"))
    assert "brs-without-fd" in codes(frame_brs)
    bus_brs = one_bus(OK_SIGNAL).replace("    protocol: canopen\n", "    protocol: canopen\n    brs: false\n")
    assert "brs-without-fd" in codes(bus_brs)
    fd = frame_brs.replace("    protocol: canopen\n", "    protocol: canopen\n    fd: true\n    brs: false\n")
    assert "brs-without-fd" not in codes(fd)


def test_can_fd_data_phase():
    fd = one_bus(OK_SIGNAL, protocol="can").replace("    protocol: can\n", "    protocol: can\n    fd: true\n"
                                                    "    bitrate: 500000\n    data_bitrate: DATA\n")
    assert not {"data-bitrate-range", "bitrate-nonstandard"} & codes(fd.replace("DATA", "2000000"))
    assert "data-bitrate-range" in codes(fd.replace("DATA", "250000"))
    assert "bitrate-nonstandard" in codes(fd.replace("DATA", "3000000"))
    classic = fd.replace("    fd: true\n", "").replace("DATA", "2000000")
    assert "data-bitrate-without-fd" in codes(classic)


def test_can_fd_bus_load():
    """The data phase of BRS frames is estimated at data_bitrate; without it the load is not estimated."""
    frames = "\n".join(f"""
        - name: f{i}
          id: 0x{0x100 + i:X}
          length: 64
          cycle_ms: 1
          signals: []""" for i in range(3))
    fd = one_bus(frames, protocol="can").replace("    protocol: can\n", "    protocol: can\n    fd: true\n"
                                                 "    bitrate: 500000\n")
    assert "bus-load" not in codes(fd)                                    # BRS frames, no data_bitrate
    assert "bus-load" in codes(fd.replace("    fd: true\n", "    fd: true\n    data_bitrate: 2000000\n"))
    assert "bus-load" not in codes(fd.replace("    fd: true\n", "    fd: true\n    data_bitrate: 8000000\n")
                                   .replace("cycle_ms: 1", "cycle_ms: 10"))


def test_receive_timeout():
    text = one_bus(OK_SIGNAL.replace("cycle_ms: 100", "cycle_ms: 100\n          timeout_ms: TIMEOUT"))
    assert "timeout-short" not in codes(text.replace("TIMEOUT", "300"))
    assert "timeout-short" in codes(text.replace("TIMEOUT", "100"))
    res, _ = run(text.replace("TIMEOUT", "300"))
    frame =build_view(res.map)["buses"][0]["devices"][0]["frames"][0]
    assert frame["period"] == "цикл 100 мс, тайм-аут 300 мс" and frame["timeout_ms"] == 300


def test_text_signals():
    def sig(extra: str, charset: str = "charset: ascii, ") -> str:
        return one_bus(OK_SIGNAL.replace("encoding: number, description: x, byte: 0, byte_length: 1",
                                         "encoding: bytes, " + charset + "description: x, " + extra))
    assert not {"string-field", "encoding-field", "schema"} & codes(sig("byte: 0, byte_length: 8, terminator: '*'"))
    assert "string-field" in codes(sig("start_bit: 4, bit_length: 16"))
    assert "string-field" in codes(sig("byte: 0, byte_length: 8, terminator: '**'"))
    # a byte array (no charset) is not text: any position, no terminator
    assert "string-field" not in codes(sig("start_bit: 4, bit_length: 16", charset=""))
    assert "encoding-field" in codes(sig("byte: 0, byte_length: 8, terminator: 0", charset=""))
    assert "encoding-field" in codes(one_bus(OK_SIGNAL.replace("byte_length: 1}", "byte_length: 1, charset: ascii}")))


def test_float_numbers():
    def sig(extra: str, encoding: str = "number") -> set[str]:
        return codes(one_bus(OK_SIGNAL.replace("encoding: number, description: x, byte: 0, byte_length: 1",
                                               f"encoding: {encoding}, description: x, byte: 0, " + extra)))
    assert not {"encoding-field", "float-length", "schema"} & sig("representation: float, factor: 0.5, unit: V")
    assert "float-length" in sig("representation: float, bit_length: 16")
    assert "encoding-field" in sig("representation: float, invalid_raw: 0xFF")
    assert "encoding-field" in sig("representation: float, source: map_version.major")
    assert "encoding-field" in sig("representation: float, byte_length: 4", encoding="enum")


def test_inhibit_rules():
    def frame(timing: str) -> set[str]:
        return codes(one_bus(f"- {{name: f, canopen: pdo_tx1, length: 8, {timing}}}"))
    assert "inhibit-long" in frame("cycle_ms: 10, trigger: event, inhibit_ms: 20")
    assert "inhibit-cyclic" in frame("cycle_ms: 10, inhibit_ms: 5")
    assert not {"inhibit-long", "inhibit-cyclic"} & frame("cycle_ms: 10, trigger: event, inhibit_ms: 0.5")
    assert not {"inhibit-long", "inhibit-cyclic"} & frame("trigger: event, inhibit_ms: 50")
    assert "yaml" not in frame("trigger: event, inhibit_ms: 50")


@pytest.mark.parametrize(("protocol", "warns"), [("canopen", True), ("j1939", True), ("can", False)])
def test_big_endian_on_little_endian_protocols(protocol, warns):
    """CANopen and J1939 carry little-endian data: a big-endian number spanning bytes is a mistake there, also outside
    a PDO; within one byte the order changes nothing."""
    frame = """
        - name: f
          id: 0x300
          length: 8
          signals:
            - {name: a, encoding: number, description: x, byte: 0, byte_length: 2, byte_order: big_endian}
            - {name: b, encoding: number, description: x, byte: 2, byte_length: 1, byte_order: big_endian}
            - {name: c, encoding: number, description: x, byte: 3, byte_length: 2}
    """
    _, report = run(one_bus(frame, protocol=protocol))
    found = [tuple(d.node) for d in report.diagnostics if d.code == "byte-order-protocol"]
    assert found == ([("buses", 0, "devices", 0, "frames", 0, "signals", 0, "byte_order")] if warns else [])


def test_encoding_fields_match_the_format_description():
    """The value fields of each encoding in docs/format.md are those the validation allows (encoding-field); the
    forms of the editors are checked against the same table (packages/forms/test/form.test.ts)."""
    from mapcan.validate import ENCODING_FIELDS

    doc = (DATA.parent.parent / "docs" / "format.md").read_text(encoding="utf-8")
    table = doc.split("#### Encodings", 1)[1].split("\n\n", 2)[2].split("\n\n", 1)[0]
    listed = {}
    for row in table.splitlines()[2:]:
        cells = [c.strip() for c in row.strip("|").split("|")]
        listed[cells[0].strip("`")] = set(re.findall(r"`(\w+)`", cells[2]))
    for key, allowed in ENCODING_FIELDS.items():
        assert {e for e, fields in listed.items() if key in fields} == set(allowed), key


FLAG_SELECTOR = """
        - name: f
          canopen: pdo_tx1
          length: 8
          signals:
            - {name: status, encoding: bitfield, description: x, byte: 0, byte_length: 1,
               flags: [{name: ok, bit: 0}, {name: mode, bit: 4, bit_length: 2, multiplexer: true,
                        values: {0: IDLE, 1: RUN, 2: TEST}}]}
            - {name: a, encoding: number, description: x, byte: 1, byte_length: 1, mux: 1}
            - {name: b, encoding: number, description: x, byte: 1, byte_length: 1, mux: 2}
"""


def test_mux_selector_may_be_a_field_of_a_bit_field():
    """#149: a field of a bit field is the selector; its values and its width are checked as a signal's."""
    c = codes(one_bus(FLAG_SELECTOR))
    assert not c & {"mux-no-selector", "bit-overlap", "mux-value-unknown", "mux-value-overflow"}
    assert "mux-value-unknown" in codes(one_bus(FLAG_SELECTOR.replace("mux: 2}", "mux: 3}")))
    # The bit field of the selector is not switched itself, and a frame has one selector
    muxed = FLAG_SELECTOR.replace("byte_length: 1,\n", "byte_length: 1, mux: 1,\n", 1)
    assert "mux-selector-muxed" in codes(one_bus(muxed))
    assert "mux-multiple-selectors" in codes(one_bus(FLAG_SELECTOR.replace("mux: 2}", "mux: 2, multiplexer: true}")))


def test_od_subindex_zero_of_an_array_or_record():
    """Subindex 0 of an array or a record holds the number of its entries (CiA 301): no signal takes it, an SDO
    exchange may read it."""
    record = """
        - name: tpdo1
          canopen: pdo_tx1
          length: 4
          signals:
            - {name: a, encoding: number, description: x, byte: 0, byte_length: 1, index: 0x2100, subindex: 1}
            - {name: b, encoding: number, description: x, byte: 1, byte_length: 1, index: 0x2100%s}
            - {name: v, encoding: number, description: x, byte: 2, byte_length: 1, index: 0x2200}
    """
    _, rep = run(one_bus(record % ""))
    d = next(d for d in rep.diagnostics if d.code == "od-subindex-zero")
    assert "'b'" in d.message and d.node[-1] == "subindex"
    assert "od-subindex-zero" in codes(one_bus(record % ", subindex: 0"))
    # From subindex 1 the record is right; a VAR keeps its value at subindex 0
    assert "od-subindex-zero" not in codes(one_bus(record % ", subindex: 2"))
