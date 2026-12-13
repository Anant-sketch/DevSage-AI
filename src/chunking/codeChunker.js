const Parser = require('tree-sitter');
const Python = require('tree-sitter-python');
const JavaScript = require('tree-sitter-javascript');

const DEFAULT_WINDOW_SIZE = 40;
const DEFAULT_WINDOW_OVERLAP = 5;

function createParser(language) {
  const parser = new Parser();
  if (language === 'python') {
    parser.setLanguage(Python);
  } else if (language === 'javascript') {
    parser.setLanguage(JavaScript);
  } else {
    throw new Error(`Unsupported language: ${language}`);
  }
  return parser;
}

function sliceLines(lines, startLine, endLine) {
  return lines.slice(startLine - 1, endLine).join('\n');
}

function getLineSpan(node) {
  const startLine = node.startPosition.row + 1;
  let endLine = node.endPosition.row + 1;
  if (node.endPosition.column === 0 && node.endPosition.row > node.startPosition.row) {
    endLine = node.endPosition.row;
  }
  return { startLine, endLine: Math.max(startLine, endLine) };
}

function extractPythonChunks(rootNode, lines, filePath) {
  const chunks = [];

  function addFunctionChunk(node, outerNode, className = null) {
    const nameNode = node.childForFieldName('name');
    const fnName = nameNode ? nameNode.text : 'anonymous';
    const targetNode = outerNode || node;
    const { startLine, endLine } = getLineSpan(targetNode);

    chunks.push({
      filePath,
      language: 'python',
      symbolName: className ? `${className}.${fnName}` : fnName,
      chunkType: className ? 'method' : 'function',
      startLine,
      endLine,
      content: sliceLines(lines, startLine, endLine),
    });
  }

  function handleClassNode(classNode, outerNode) {
    const nameNode = classNode.childForFieldName('name');
    const className = nameNode ? nameNode.text : 'AnonymousClass';
    const bodyNode = classNode.childForFieldName('body');
    const classSpan = getLineSpan(outerNode || classNode);

    const methodChunks = [];
    if (bodyNode) {
      for (const child of bodyNode.namedChildren) {
        if (child.type === 'function_definition') {
          methodChunks.push({ fnNode: child, outer: child });
        } else if (child.type === 'decorated_definition') {
          const inner = child.childForFieldName('definition');
          if (inner && inner.type === 'function_definition') {
            methodChunks.push({ fnNode: inner, outer: child });
          }
        }
      }
    }

    if (methodChunks.length === 0) {
      chunks.push({
        filePath,
        language: 'python',
        symbolName: className,
        chunkType: 'class',
        startLine: classSpan.startLine,
        endLine: classSpan.endLine,
        content: sliceLines(lines, classSpan.startLine, classSpan.endLine),
      });
      return;
    }

    // Emit the class header (signature + class attributes before first method),
    // then emit each method separately so lines are not duplicated.
    const firstMethodSpan = getLineSpan(methodChunks[0].outer);
    const headerEndLine = Math.max(classSpan.startLine, firstMethodSpan.startLine - 1);
    chunks.push({
      filePath,
      language: 'python',
      symbolName: className,
      chunkType: 'class',
      startLine: classSpan.startLine,
      endLine: headerEndLine,
      content: sliceLines(lines, classSpan.startLine, headerEndLine),
    });

    for (const item of methodChunks) {
      addFunctionChunk(item.fnNode, item.outer, className);
    }
  }

  for (const node of rootNode.namedChildren) {
    if (node.type === 'function_definition') {
      addFunctionChunk(node, node, null);
    } else if (node.type === 'class_definition') {
      handleClassNode(node, node);
    } else if (node.type === 'decorated_definition') {
      const definition = node.childForFieldName('definition');
      if (definition && definition.type === 'function_definition') {
        addFunctionChunk(definition, node, null);
      } else if (definition && definition.type === 'class_definition') {
        handleClassNode(definition, node);
      }
    }
  }

  return chunks;
}

function isJsFunctionValue(node) {
  return (
    node &&
    (node.type === 'arrow_function' ||
      node.type === 'function_expression' ||
      node.type === 'function' ||
      node.type === 'generator_function')
  );
}

function extractJsChunks(rootNode, lines, filePath) {
  const chunks = [];

  function addChunk(node, symbolName, chunkType) {
    const { startLine, endLine } = getLineSpan(node);
    chunks.push({
      filePath,
      language: 'javascript',
      symbolName,
      chunkType,
      startLine,
      endLine,
      content: sliceLines(lines, startLine, endLine),
    });
  }

  function handleClass(classNode, outerNode) {
    const nameNode = classNode.childForFieldName('name');
    const className = nameNode ? nameNode.text : 'AnonymousClass';
    const bodyNode = classNode.childForFieldName('body');
    const classSpan = getLineSpan(outerNode || classNode);

    const methods = [];
    if (bodyNode) {
      for (const member of bodyNode.namedChildren) {
        if (member.type === 'method_definition') {
          methods.push(member);
        }
      }
    }

    if (methods.length === 0) {
      addChunk(outerNode || classNode, className, 'class');
      return;
    }

    const firstMethodSpan = getLineSpan(methods[0]);
    const headerEndLine = Math.max(classSpan.startLine, firstMethodSpan.startLine - 1);
    chunks.push({
      filePath,
      language: 'javascript',
      symbolName: className,
      chunkType: 'class',
      startLine: classSpan.startLine,
      endLine: headerEndLine,
      content: sliceLines(lines, classSpan.startLine, headerEndLine),
    });

    for (const method of methods) {
      const mNameNode = method.childForFieldName('name');
      const mName = mNameNode ? mNameNode.text : 'anonymous';
      addChunk(method, `${className}.${mName}`, 'method');
    }
  }

  function handleStatement(node, outerNode = node) {
    if (node.type === 'function_declaration' || node.type === 'generator_function_declaration') {
      const nameNode = node.childForFieldName('name');
      addChunk(outerNode, nameNode ? nameNode.text : 'anonymous', 'function');
      return;
    }

    if (node.type === 'class_declaration') {
      handleClass(node, outerNode);
      return;
    }

    if (node.type === 'export_statement') {
      const decl = node.childForFieldName('declaration');
      if (decl) {
        handleStatement(decl, node);
      }
      return;
    }

    if (node.type === 'lexical_declaration' || node.type === 'variable_declaration') {
      for (const declarator of node.namedChildren) {
        if (declarator.type !== 'variable_declarator') continue;
        const idNode = declarator.childForFieldName('name');
        const valueNode = declarator.childForFieldName('value');
        if (idNode && isJsFunctionValue(valueNode)) {
          addChunk(outerNode, idNode.text, 'function');
        }
      }
      return;
    }

    if (node.type === 'expression_statement') {
      const expr = node.namedChildren[0];
      if (expr && expr.type === 'assignment_expression') {
        const left = expr.childForFieldName('left');
        const right = expr.childForFieldName('right');
        if (left && isJsFunctionValue(right)) {
          addChunk(outerNode, left.text, 'function');
        }
      }
    }
  }

  for (const node of rootNode.namedChildren) {
    handleStatement(node, node);
  }

  return chunks;
}

/**
 * Builds line-window fallback chunks for lines not already covered by AST chunks.
 */
function buildWindowChunks(lines, filePath, language, astChunks, windowSize = DEFAULT_WINDOW_SIZE, overlap = DEFAULT_WINDOW_OVERLAP) {
  const covered = new Array(lines.length + 1).fill(false);
  for (const chunk of astChunks) {
    for (let line = chunk.startLine; line <= chunk.endLine && line <= lines.length; line += 1) {
      covered[line] = true;
    }
  }

  const uncoveredRanges = [];
  let rangeStart = null;

  for (let line = 1; line <= lines.length; line += 1) {
    if (!covered[line] && rangeStart === null) {
      rangeStart = line;
    } else if (covered[line] && rangeStart !== null) {
      uncoveredRanges.push([rangeStart, line - 1]);
      rangeStart = null;
    }
  }
  if (rangeStart !== null) {
    uncoveredRanges.push([rangeStart, lines.length]);
  }

  const windowChunks = [];
  const step = Math.max(1, windowSize - overlap);

  for (const [rawStart, rawEnd] of uncoveredRanges) {
    let start = rawStart;
    let end = rawEnd;
    while (start <= end && lines[start - 1].trim() === '') start += 1;
    while (end >= start && lines[end - 1].trim() === '') end -= 1;
    if (start > end) continue;

    let cursor = start;
    while (cursor <= end) {
      const winEnd = Math.min(end, cursor + windowSize - 1);
      const content = sliceLines(lines, cursor, winEnd);
      // Skip whitespace-only or lone closing-brace leftovers from class blocks.
      if (content.replace(/[{}()[\];,\s]/g, '').length > 0) {
        windowChunks.push({
          filePath,
          language,
          symbolName: null,
          chunkType: 'window',
          startLine: cursor,
          endLine: winEnd,
          content,
        });
      }
      if (winEnd === end) break;
      cursor += step;
    }
  }

  return windowChunks;
}

/**
 * Parses a Python or JavaScript source file into function/class/method chunks
 * plus line-window fallback chunks for remaining top-level code.
 */
function chunkSourceFile({
  filePath,
  language,
  content,
  windowSize = DEFAULT_WINDOW_SIZE,
  windowOverlap = DEFAULT_WINDOW_OVERLAP,
}) {
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');

  const parser = createParser(language);
  const tree = parser.parse(normalized);

  const astChunks =
    language === 'python'
      ? extractPythonChunks(tree.rootNode, lines, filePath)
      : extractJsChunks(tree.rootNode, lines, filePath);

  const windowChunks = buildWindowChunks(
    lines,
    filePath,
    language,
    astChunks,
    windowSize,
    windowOverlap
  );

  return [...astChunks, ...windowChunks].sort((a, b) => a.startLine - b.startLine);
}

module.exports = {
  DEFAULT_WINDOW_SIZE,
  DEFAULT_WINDOW_OVERLAP,
  chunkSourceFile,
};
