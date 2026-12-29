"""Works out Molang, the small language in Bedrock's entity files: "query.is_baby ? Texture.baby : Texture.default"."""
import functools
import math
import re

TOKEN = re.compile(r"\s*(?:(\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+)f?|'([^']*)'|([A-Za-z_][\w.]*)|(\?\?|&&|\|\||==|!=|<=|>=|->|[-+*/!<>?:=;,()\[\]{}]))")
SHORT = {'q': 'query', 'v': 'variable', 't': 'temp', 'c': 'context'}
LEVELS = [('??',), ('||',), ('&&',), ('==', '!='), ('<', '>', '<=', '>='), ('+', '-'), ('*', '/')]


class Return(Exception):
    pass


def tokens(text):
    at, found = 0, []
    text = text.rstrip()
    while at < len(text):
        match = TOKEN.match(text, at)
        if not match:
            raise ValueError(f'What is this: {text[at:at + 30]!r}')
        number, string, name, sign = match.groups()
        found.append(('number', float(number)) if number is not None else ('string', string) if string is not None else ('name', full(name)) if name else ('sign', sign))
        at = match.end()
    return found + [('end', None)]


def full(name):
    first, dot, rest = name.lower().partition('.')
    return SHORT.get(first, first) + dot + rest


class Parser:
    def __init__(self, text):
        self.list, self.at = tokens(text), 0

    def take(self, sign):
        if self.list[self.at] == ('sign', sign):
            self.at += 1
            return True
        return False

    def need(self, sign):
        if not self.take(sign):
            raise ValueError(f'Expected {sign}, got {self.list[self.at]}')

    def program(self, end=('end', None)):
        lines = []
        while self.list[self.at] != end:
            if not self.take(';'):
                lines.append(self.expression())
        self.at += 1
        return ('all', lines)

    def expression(self):
        if self.list[self.at] == ('name', 'return'):
            self.at += 1
            return ('return', self.expression())
        left = self.choice()
        return ('set', left[1], self.expression()) if left[0] == 'name' and self.take('=') else left

    def choice(self):
        test = self.level(0)
        if not self.take('?'):
            return test
        yes = self.expression()
        return ('choice', test, yes, self.expression() if self.take(':') else ('value', 0.0))

    def level(self, depth):
        if depth == len(LEVELS):
            return self.single()
        left = self.level(depth + 1)
        while self.list[self.at][0] == 'sign' and self.list[self.at][1] in LEVELS[depth]:
            sign = self.list[self.at][1]
            self.at += 1
            left = (sign, left, self.level(depth + 1))
        return left

    def single(self):
        if self.take('-'):
            return ('-', ('value', 0.0), self.single())
        if self.take('!'):
            return ('not', self.single())
        if self.take('+'):
            return self.single()
        if self.take('('):
            inside = self.expression()
            self.need(')')
            return inside
        if self.take('{'):
            return self.program(('sign', '}'))
        kind, value = self.list[self.at]
        self.at += 1
        if kind in ('number', 'string'):
            return ('value', value)
        if kind != 'name':
            raise ValueError(f'Not a value: {value!r}')
        if self.take('('):
            inside = []
            while not self.take(')'):
                inside.append(self.expression())
                self.take(',')
            return ('call', value, inside)
        if self.take('['):
            place = self.expression()
            self.need(']')
            return ('item', value, place)
        return ('name', value)


parse = functools.lru_cache(None)(lambda text: Parser(text).program())
turn = math.radians
MATH = {
    'sin': lambda x: math.sin(turn(x)), 'cos': lambda x: math.cos(turn(x)), 'abs': abs, 'sqrt': lambda x: math.sqrt(max(0, x)), 'floor': math.floor, 'ceil': math.ceil, 'round': round,
    'trunc': math.trunc, 'exp': math.exp, 'ln': lambda x: math.log(x) if x > 0 else 0, 'pow': lambda x, y: x ** y, 'mod': lambda x, y: math.fmod(x, y) if y else 0, 'min': min, 'max': max,
    'clamp': lambda x, low, high: max(low, min(high, x)), 'lerp': lambda a, b, by: a + (b - a) * by, 'lerprotate': lambda a, b, by: a + ((b - a + 180) % 360 - 180) * by,
    'hermite_blend': lambda x: 3 * x * x - 2 * x ** 3, 'atan2': lambda y, x: math.degrees(math.atan2(y, x)), 'atan': lambda x: math.degrees(math.atan(x)),
    'acos': lambda x: math.degrees(math.acos(max(-1, min(1, x)))), 'asin': lambda x: math.degrees(math.asin(max(-1, min(1, x)))),
    'random': lambda low=0, high=1: low, 'random_integer': lambda low=0, high=1: low, 'die_roll': lambda count, low, high: low * count, 'die_roll_integer': lambda count, low, high: low * count,
    'pi': lambda: math.pi, 'min_angle': lambda x: (x + 180) % 360 - 180,
}
isTrue = lambda value: value not in (0, 0.0, '', None, False)
number = lambda value: float(value) if isinstance(value, (int, float)) else 0.0


class Molang:
    """ask(name, values) answers a query. arrays: what Array.x stands for. variables stay between lines."""

    def __init__(self, ask, variables=None):
        self.ask, self.variables, self.arrays, self.unknown = ask, dict(variables or {}), {}, set()

    def run(self, text, this=0.0):
        if not isinstance(text, str):
            return float(text)
        self.this = this
        try:
            return self.work(parse(text))
        except Return as result:
            return result.args[0]

    def work(self, node):
        kind = node[0]
        if kind == 'value':
            return node[1]
        if kind == 'all':
            result = 0.0
            for line in node[1]:
                result = self.work(line)
            return result
        if kind == 'return':
            raise Return(self.work(node[1]))
        if kind == 'set':
            self.variables[node[1]] = self.work(node[2])
            return 0.0
        if kind == 'choice':
            return self.work(node[2] if isTrue(self.work(node[1])) else node[3])
        if kind == 'not':
            return float(not isTrue(self.work(node[1])))
        if kind == 'item':
            array = self.arrays[node[1]]
            return self.work(parse(array[int(max(0, number(self.work(node[2])))) % len(array)]))
        if kind == 'name':
            return self.name(node[1], ())
        if kind == 'call':
            return self.name(node[1], tuple(self.work(value) for value in node[2]))
        if kind == '&&':
            return float(isTrue(self.work(node[1])) and isTrue(self.work(node[2])))
        if kind == '||':
            return float(isTrue(self.work(node[1])) or isTrue(self.work(node[2])))
        if kind == '??':
            return self.work(node[1]) if node[1][0] != 'name' or node[1][1] in self.variables else self.work(node[2])
        left, right = self.work(node[1]), self.work(node[2])
        if kind in ('==', '!='):
            return float((left == right) == (kind == '=='))
        left, right = number(left), number(right)
        if kind in ('<', '>', '<=', '>='):
            return float({'<': left < right, '>': left > right, '<=': left <= right, '>=': left >= right}[kind])
        return left + right if kind == '+' else left - right if kind == '-' else left * right if kind == '*' else left / right if right else 0.0

    def name(self, name, values):
        first, _, rest = name.partition('.')
        if first == 'math':
            return float(MATH[rest](*[number(value) for value in values]))
        if first == 'query':
            return self.ask(rest, values)
        if first in ('variable', 'temp'):
            if name not in self.variables:
                self.unknown.add(name)
            return self.variables.get(name, 0.0)
        if name == 'this':
            return self.this
        if name in ('true', 'false'):
            return float(name == 'true')
        # Texture.x, Geometry.x and Material.x stand for themselves.
        return name
