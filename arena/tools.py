"""Tools without AI: check what can be checked reliably.

calculation_check(text) – maths: recomputes chains of equations and checks that transformations keep the solution
code_test(...)          – computer science: runs the student's code and the code of the own solution with test inputs and compares

Calculator and calculation check need no libraries; the optional SymPy add-on (computer algebra) runs in its own process.
Result dicts: {"tool", "findings", "summary"} – shown in the chat tab.
"""
from __future__ import annotations

import ast
import importlib.util
import json
import math
import os
import re
import signal
import subprocess
import sys
import tempfile

try:
    import resource
except ImportError:      # Windows without a container
    resource = None

SANDBOX_ENV = {"PATH": "/usr/bin:/bin", "PYTHONIOENCODING": "utf-8"}
MAX_EXPONENT = 12             # school maths: only small fixed exponents (9**9**9**9 would block the server)
CODE_TIMEOUT_S = 3
CAS_TIMEOUT_S = 10
MAX_TEST_INPUTS = 6
MAX_EXPRESSION = 300
MB = 1024 ** 2

# ------------------------------------------------------------------ calculation check
VARIABLES = "xythab"  # possible variables (one variable per line)


def normalize(line: str) -> str:
    """LaTeX/school notation → Python arithmetic (decimal comma, ·, ÷, \\frac, \\sqrt …)."""
    line = line.replace("$", "").replace("\\%", "%")
    line = re.sub(r"(?<=[\d)])\s*:\s*(?=[\d(])", " / ", line)  # 25 : 5 → division (a colon is text otherwise)
    for _ in range(3):
        line = re.sub(r"\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}", r"((\1)/(\2))", line)
    line = re.sub(r"\\sqrt\{([^{}]*)\}", r"sqrt(\1)", line)
    line = re.sub(r"\\(mathrm|text)\{[^{}]*\}", "", line)
    replacements = {"\\cdot": "*", "\\times": "*", "·": "*", "×": "*", "÷": "/", ":": " ", "−": "-", "–": "-", "²": "^2", "³": "^3",
                    "{,}": ".", "\\,": "", "\\;": "", "\\approx": "≈", "\\Rightarrow": "⇒", "√": "sqrt", "€": "", "%": "/100"}
    for old, new in replacements.items():
        line = line.replace(old, new)
    line = re.sub(r"(\d),(\d)", r"\1.\2", line)  # decimal comma
    return line.replace("^", "**").replace("{", "(").replace("}", ")")


def _implicit_multiplication(expression: str) -> str:
    expression = re.sub(r"(\d|\))\s*(?=[a-z(])", r"\1*", expression)
    expression = re.sub(r"([a-z])\s*(?=\()", r"\1*", expression)
    return expression.replace("sqrt*(", "sqrt(")


_ALLOWED_CHARACTERS = re.compile(r"^[\d\s+\-*/().a-z]*$")
_ALLOWED_NODES = (ast.Expression, ast.BinOp, ast.UnaryOp, ast.Constant, ast.Name, ast.Load, ast.Call,
                  ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow, ast.USub, ast.UAdd)


def _is_safe(tree: ast.AST) -> bool:
    for node in ast.walk(tree):
        if not isinstance(node, _ALLOWED_NODES):
            return False
        if isinstance(node, ast.Call) and not (isinstance(node.func, ast.Name) and node.func.id == "sqrt"):
            return False
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Pow):
            exponent = node.right
            if isinstance(exponent, ast.UnaryOp) and isinstance(exponent.op, (ast.USub, ast.UAdd)):
                exponent = exponent.operand
            if not (isinstance(exponent, ast.Constant) and isinstance(exponent.value, (int, float)) and abs(exponent.value) <= MAX_EXPONENT):
                return False
    return True


def evaluate(expression: str, variable: str | None, value: float = 0.0) -> float | None:
    """Safely evaluates arithmetic (numbers, + - * / ** ( ), sqrt, at most one variable). None if not computable."""
    expression = _implicit_multiplication(expression.strip())
    if not expression or not _ALLOWED_CHARACTERS.match(expression):
        return None
    names = set(re.findall(r"[a-z]+", expression)) - {"sqrt"}
    if names - ({variable} if variable else set()):
        return None
    try:
        tree = ast.parse(expression, mode="eval")
    except SyntaxError:
        return None
    if not _is_safe(tree):
        return None
    try:
        return float(eval(compile(tree, "<calculation>", "eval"), {"__builtins__": {}}, {"sqrt": math.sqrt, variable or "_": value}))
    except (ArithmeticError, ValueError, TypeError, OverflowError):
        return None


def _format_number(value: float) -> str:
    return (f"{value:.4g}" if abs(value) < 1e6 else f"{value:.3e}").replace(".", ",")


def _solve_linear(left: str, right: str, variable: str) -> float | None:
    """Solution of left = right if linear in the variable. None if not linear or not computable."""
    if evaluate(left, variable, 0) is None or evaluate(right, variable, 0) is None:
        return None
    difference = lambda x: (evaluate(left, variable, x) or 0) - (evaluate(right, variable, x) or 0)
    at0, at1, at2 = difference(0), difference(1), difference(2)
    if abs((at2 - at1) - (at1 - at0)) > 1e-9:
        return None  # not linear
    slope = at1 - at0
    if abs(slope) < 1e-12:
        return None
    return -at0 / slope


def _sides(line: str) -> list[str]:
    """The arithmetic parts of one line, split at =, ≈ and ⇒."""
    parts = [part.strip(" .,;") for part in re.split(r"=|≈|⇒", line)]
    pattern = r"(?:[\d\s+\-*/().]|sqrt|(?<![a-zäöüß])[a-z](?![a-zäöüß]))+$"
    return [(match.group(0).strip() if (match := re.search(pattern, part)) else "") for part in parts]


def calculation_check(text: str) -> dict:
    findings = []
    previous = None  # (line number, solution) of the last linear equation
    for number, raw in enumerate(text.splitlines(), 1):
        line = raw.split("|")[0]
        if "=" not in line and "≈" not in line:
            continue
        normalized = re.sub(r"^\s*\(?[a-z0-9]\)\s+", "", normalize(line).lower())  # enumeration (a), 1.
        parts = _sides(normalized)
        if len(parts) < 2:
            continue
        variable = next((v for v in VARIABLES if any(re.search(rf"(?<![a-z]){v}(?![a-z])", part) for part in parts)), None)
        # a) pure arithmetic chains (without variable): compare each part with the next one
        values = [(part, evaluate(part, None)) for part in parts if not variable or not re.search(rf"(?<![a-z]){variable}(?![a-z])", part)]
        values = [(part, value) for part, value in values if value is not None]
        approximate = "≈" in normalized or "rund" in raw.lower()
        pairs = []
        for (_, first), (_, second) in zip(values, values[1:]):
            tolerance = max(0.011 * abs(first), 0.006) if approximate else max(0.005 * abs(first), 1e-6)
            pairs.append((abs(first - second) <= tolerance, first, second))
        if pairs:
            wrong = next((pair for pair in pairs if not pair[0]), None)
            short = re.sub(r"\s+", " ", raw.replace("$", "")).strip()[:55]
            if wrong:
                findings.append({"ok": False, "zeile": number, "text": f"Rechenfehler in Zeile {number} („{short}“): {_format_number(wrong[1])} ≠ {_format_number(wrong[2])}"})
            else:
                findings.append({"ok": True, "zeile": number, "text": f"Zeile {number} stimmt („{short}“)"})
        # b) linear equation in one variable: does the solution stay the same across the transformations?
        if variable and len(parts) == 2:
            solution = _solve_linear(parts[0], parts[1], variable)
            if solution is not None:
                if previous and abs(previous[1] - solution) > 1e-6:
                    findings.append({"ok": False, "zeile": number, "text": f"Umformungsfehler: Zeile {previous[0]} hat {variable} = {_format_number(previous[1])}, "
                                                                          f"Zeile {number} („{raw.strip()[:30]}“) hat {variable} = {_format_number(solution)}"})
                elif previous:
                    findings.append({"ok": True, "zeile": number, "text": f"Zeile {number}: Umformung korrekt ({variable} = {_format_number(solution)})"})
                previous = (number, solution)
    errors = [finding for finding in findings if not finding["ok"]]
    if not findings:
        summary = "Keine nachrechenbaren Gleichungen gefunden."
    elif errors:
        summary = f"{len(errors)} Rechen- oder Umformungsfehler gefunden."
    else:
        summary = f"Alle {len(findings)} geprüften Rechnungen stimmen."
    return {"tool": "Rechen-Check", "findings": findings, "summary": summary}


# ------------------------------------------------------------------ code test
def is_code(text: str) -> bool:
    return bool(re.search(r"^\s*(def |for |while |print\(|\w+\s*=\s*input\()", text or "", re.M))


def _kill_group(process: subprocess.Popen) -> None:
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except OSError:
        pass   # already gone


def _limit_code_process() -> None:
    """Runs in the child before start: limit CPU time, memory, file size; no further processes."""
    os.setsid()
    resource.setrlimit(resource.RLIMIT_CPU, (CODE_TIMEOUT_S, CODE_TIMEOUT_S))
    resource.setrlimit(resource.RLIMIT_AS, (512 * MB, 512 * MB))
    resource.setrlimit(resource.RLIMIT_FSIZE, (MB, MB))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_NOFILE, (64, 64))
    resource.setrlimit(resource.RLIMIT_NPROC, (0, 0))   # no fork: nothing survives the time limit


def _program_for(code: str, test_input: str, function: str | None) -> tuple[str, str]:
    """Source to run and its stdin: call the function with the input, or run the script with the input on stdin."""
    if not function:
        return code, (test_input or "") + "\n"
    signature = re.search(rf"def\s+{function}\s*\(([^)]*)\)", code)
    without_parameters = signature is not None and not signature.group(1).strip()
    try:
        argument = repr(ast.literal_eval(test_input))
    except (ValueError, SyntaxError):
        argument = repr(test_input)
    call = f"{function}()" if without_parameters else f"{function}({argument})"
    return code + f"\n\nimport sys as _s\n_r = {call}\n_s.stdout.write('\\n@@' + (_r if isinstance(_r, str) else repr(_r)))\n", ""


def _run_code(code: str, test_input: str, function: str | None) -> str:
    """Runs the code and returns the observable output: last printed output, else the function's return value."""
    source, stdin = _program_for(code, test_input, function)
    folder = tempfile.mkdtemp(prefix="codetest-")
    path = os.path.join(folder, "programm.py")
    with open(path, "w", encoding="utf8") as handle:
        handle.write(source)
    try:
        process = subprocess.Popen([sys.executable, "-I", "-S", path], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                   cwd=folder, env=SANDBOX_ENV, close_fds=True, preexec_fn=_limit_code_process if resource else None)
        try:
            stdout, stderr = process.communicate(stdin, timeout=CODE_TIMEOUT_S)
        finally:
            _kill_group(process)   # also end split-off children of the group
        output = stdout.strip()
        if process.returncode != 0 and not output:
            return "Fehler: " + (stderr.strip().splitlines() or ["?"])[-1][:80]
        if function:
            printed, _, returned = output.rpartition("@@")
            if returned == "None" and printed.strip():
                returned = printed.split()[-1].split(":")[-1]
            return returned
        return output.split()[-1].split(":")[-1] if output else ""
    except subprocess.TimeoutExpired:
        return "Zeitlimit (Endlosschleife?)"
    except OSError as error:
        return f"Fehler: {error}"
    finally:
        try:
            os.remove(path)
            os.rmdir(folder)
        except OSError:
            pass   # temp folder cleanup is best effort


def code_test(student_code: str, own_code: str, test_inputs: list) -> dict:
    """Runs both programs with the same inputs. Function or script – each side as it is written."""
    student_function = re.search(r"def\s+(\w+)\s*\(", student_code or "")
    own_function = re.search(r"def\s+(\w+)\s*\(", own_code or "")
    # a script with input() is started as a script, otherwise the (first) function is called
    student_call = None if re.search(r"input\(", student_code or "") or not student_function else student_function.group(1)
    own_call = None if re.search(r"^[^#\n]*input\(", own_code or "", re.M) or not own_function else own_function.group(1)
    findings = []
    if not student_call and "input(" not in (student_code or ""):
        test_inputs = [""]  # program without input: run exactly once (ignore the model's test inputs)
    for test_input in [re.split(r"\s+[(\[]|\s+[-–→]\s|\s*#", str(raw))[0].strip() for raw in (test_inputs or [])][:MAX_TEST_INPUTS]:
        student = _run_code(student_code, test_input, student_call)
        own = _run_code(own_code, test_input, own_call) if own_code else None
        findings.append({"ok": own is not None and student == own,
                         "text": (f"Eingabe {test_input!r}: " if test_input else "Programmlauf: ") + f"Schüler → {student}" + (f" · eigene Lösung → {own}" if own is not None else "")})
    failed = sum(not finding["ok"] for finding in findings)
    summary = (f"{len(findings) - failed} von {len(findings)} Tests liefern dasselbe wie die eigene Lösung." if findings
               else "Keine Testeingaben vorhanden.")
    if findings and failed == len(findings):
        summary += " Achtung: Wenn alle Tests abweichen, kann auch die eigene Lösung falsch sein."
    return {"tool": "Code-Test", "findings": findings, "summary": summary}


def code_part(text: str) -> str:
    """Only the code of a mixed answer ("(a) 10 (b) <code>"): from the first code line on."""
    fenced = re.search(r"```(?:python)?\n(.*?)```", text or "", re.S)
    if fenced:
        return fenced.group(1)
    lines = (text or "").splitlines()
    for index, line in enumerate(lines):
        if re.match(r"^\s*(def |for |while |if |import |print\(|[A-Za-z_]\w*\s*=[^=])", line):
            return "\n".join(lines[index:])
    return text


def check_answer(subject: str, task_type: str, answer: str, own_solution: dict | None, code_allowed: bool = False) -> dict:
    """code_allowed=False: code typed in by people is never executed (switch in the settings)."""
    own_solution = own_solution or {}
    if is_code(answer) and (subject == "Informatik" or task_type == "code"):
        if not code_allowed:
            return {"tool": None, "findings": [], "summary": "Code-Test ist ausgeschaltet (Einstellungen → Sicherheit → Code ausführen)."}
        return code_test(code_part(answer), code_part(own_solution.get("code", "")), own_solution.get("test_inputs", []))
    if subject in ("Mathe", "Informatik"):
        result = calculation_check(answer)
        if result["findings"] or subject == "Mathe":
            return result
    hint = " Idee: LanguageTool für Rechtschreibung und Grammatik." if subject in ("Deutsch", "Englisch") else ""
    return {"tool": None, "findings": [], "summary": f"Für diese Aufgabe gibt es kein passendes Werkzeug.{hint}"}


# ------------------------------------------------------------------ SymPy add-on (computer algebra)
CAS_TASKS = ("berechne", "vereinfache", "loese", "ableiten", "integriere", "faktorisiere")   # tool arguments the models send (German prompt)
_CAS_FUNCTIONS = {"sqrt", "sin", "cos", "tan", "asin", "acos", "atan", "exp", "log", "ln", "pi", "E", "Abs", "factorial", "binomial", "floor", "ceiling", "oo"}
_CAS_CHARACTERS = re.compile(r"^[0-9A-Za-z+\-*/^().,=;\s]*$")

_CAS_CHILD = r"""
import json, sys
import sympy as sp
from sympy.parsing.sympy_parser import parse_expr, standard_transformations, implicit_multiplication_application, convert_xor
request = json.loads(sys.stdin.read())
functions = {n: getattr(sp, n) for n in ("sqrt", "sin", "cos", "tan", "asin", "acos", "atan", "exp", "log", "pi", "E", "Abs", "factorial", "binomial", "floor", "ceiling", "oo")}
functions["ln"] = sp.log
names = {"Integer": sp.Integer, "Float": sp.Float, "Rational": sp.Rational, "Symbol": sp.Symbol, **functions}
transformations = standard_transformations + (implicit_multiplication_application, convert_xor)
parse = lambda text: parse_expr(text, global_dict=names, local_dict={}, transformations=transformations)
task, expression, name = request["task"], request["expression"], request.get("variable") or None
variable = sp.Symbol(name) if name else None
if task == "loese":
    equations = [t for t in expression.replace(";", ",").split(",") if t.strip()] if expression.count("=") > 1 else [expression]
    parsed = [sp.Eq(parse(t.split("=")[0]), parse(t.split("=")[1])) if "=" in t else parse(t) for t in equations]
    free = sorted(set().union(*[e.free_symbols for e in parsed]), key=str)
    result = sp.solve(parsed if len(parsed) > 1 else parsed[0], [variable] if variable else free, dict=True)
elif task == "ableiten":
    e = parse(expression); result = sp.diff(e, variable or sorted(e.free_symbols, key=str)[0])
elif task == "integriere":
    e = parse(expression); result = sp.integrate(e, variable or sorted(e.free_symbols, key=str)[0])
elif task == "vereinfache":
    result = sp.simplify(parse(expression))
elif task == "faktorisiere":
    result = sp.factor(parse(expression))
else:
    e = parse(expression); result = sp.N(e, 12) if not e.free_symbols else sp.simplify(e)
print(str(result)[:500])
"""


def sympy_available() -> bool:
    return importlib.util.find_spec("sympy") is not None


def _limit_cas_process() -> None:
    """Like the code test, only with more time and memory for loading SymPy."""
    os.setsid()
    resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
    resource.setrlimit(resource.RLIMIT_AS, (1024 * MB, 1024 * MB))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_NOFILE, (256, 256))
    resource.setrlimit(resource.RLIMIT_NPROC, (0, 0))


def _cas_input_problem(expression: str, variable: str | None) -> str | None:
    if not expression.strip() or not _CAS_CHARACTERS.match(expression) or "__" in expression or re.search(r"[A-Za-z_)\]]\s*\.", expression):
        return "Fehler: Ausdruck enthält unerlaubte Zeichen."
    names = set(re.findall(r"[A-Za-z_][A-Za-z_0-9]*", expression))
    if any(len(name) > 1 and name not in _CAS_FUNCTIONS for name in names):
        return "Fehler: nur einbuchstabige Variablen und Funktionen wie sqrt, sin, log, exp, pi."
    if variable and not re.fullmatch(r"[a-z]", variable):
        return "Fehler: Variable muss ein einzelner Buchstabe sein."
    return None


def cas(task: str, expression: str, variable: str | None = None) -> str:
    """SymPy call for a model. The input is checked strictly (only numbers, operators, allowed functions and
    single-letter variables) and evaluated in its own limited process – parse_expr uses eval internally."""
    if not sympy_available():
        return "Fehler: SymPy ist nicht installiert."
    task = str(task or "berechne").strip().lower()
    if task not in CAS_TASKS:
        return f"Fehler: unbekannte Aufgabe (erlaubt: {', '.join(CAS_TASKS)})."
    expression, variable = str(expression or "")[:MAX_EXPRESSION], (str(variable).strip() if variable else None)
    if (problem := _cas_input_problem(expression, variable)):
        return problem
    try:
        process = subprocess.Popen([sys.executable, "-I", "-c", _CAS_CHILD], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   text=True, env=SANDBOX_ENV, close_fds=True, preexec_fn=_limit_cas_process if resource else None)
        try:
            output, errors = process.communicate(json.dumps({"task": task, "expression": expression, "variable": variable}), timeout=CAS_TIMEOUT_S)
        finally:
            _kill_group(process)
        if process.returncode != 0:
            return "Fehler: " + ((errors or "").strip().splitlines() or ["nicht berechenbar"])[-1][:160]
        return output.strip() or "keine Lösung"
    except subprocess.TimeoutExpired:
        return "Fehler: Zeitlimit (über 10 Sekunden)."
    except OSError as error:
        return f"Fehler: {error}"
