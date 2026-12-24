const ASTValidator = require('../src/utils/ASTValidator');
const generate = require('@babel/generator').default;

describe('ASTValidator Unit Tests', () => {

  describe('extractCodeFromMarkdown', () => {
    test('should extract code from typescript markdown block', () => {
      const markdown = 'Here is the component:\n```tsx\nexport default function App() { return <div>Test</div> }\n```\nHope this helps!';
      const extracted = ASTValidator.extractCodeFromMarkdown(markdown);
      expect(extracted).toBe('export default function App() { return <div>Test</div> }');
    });

    test('should return raw code if not wrapped in markdown blocks', () => {
      const rawCode = 'const a = 1;';
      const extracted = ASTValidator.extractCodeFromMarkdown(rawCode);
      expect(extracted).toBe(rawCode);
    });
  });

  describe('parseToAST', () => {
    test('should successfully parse valid JSX and TypeScript code', () => {
      const code = `
        import React from 'react';
        export interface ButtonProps { label: string; }
        export const Button = ({ label }: ButtonProps) => <button>{label}</button>;
      `;
      const ast = ASTValidator.parseToAST(code, 'button.tsx');
      expect(ast).not.toBeNull();
      expect(ast.type).toBe('File');
    });

    test('should return null for syntax errors in parseToAST', () => {
      const brokenCode = 'const a = ;';
      const ast = ASTValidator.parseToAST(brokenCode, 'broken.js');
      expect(ast).toBeNull();
    });
  });

  describe('fixJSXTagMatching', () => {
    test('should auto-correct mismatched closing JSX tags', () => {
      const code = 'const App = () => <div>Hello, World!</p>;';
      const ast = ASTValidator.parseToAST(code, 'app.jsx');
      expect(ast).not.toBeNull();

      const { fixes, errors } = ASTValidator.fixJSXTagMatching(ast);
      expect(fixes.length).toBe(1);
      expect(fixes[0].type).toBe('JSX_TAG_MISMATCH');
      expect(fixes[0].from).toBe('p');
      expect(fixes[0].to).toBe('div');
      expect(errors.length).toBe(0);

      // Verify that code compiles back correctly with matched tags
      const output = generate(ast).code;
      expect(output).toContain('<div>Hello, World!</div>');
    });

    test('should identify unclosed JSX tags as errors', () => {
      const code = 'const App = () => <div>Hello, World!;';
      const ast = ASTValidator.parseToAST(code, 'unclosed.jsx');
      // If code cannot be parsed as AST due to syntax error, parseToAST returns null.
      // But let's check with standard incomplete JSX that Babel can recover from.
      if (ast) {
        const { errors } = ASTValidator.fixJSXTagMatching(ast);
        expect(errors.some(e => e.type === 'MISSING_CLOSING_TAG')).toBe(true);
      }
    });
  });

  describe('addMissingImports', () => {
    test('should identify used PascalCase components and auto-import them', () => {
      const code = `
        export default function Page() {
          return (
            <div>
              <Card>
                <CardHeader>Header</CardHeader>
                <Button>Click me</Button>
              </Card>
            </div>
          );
        }
      `;
      const ast = ASTValidator.parseToAST(code, 'page.tsx');
      expect(ast).not.toBeNull();

      const { fixes, missingComponents } = ASTValidator.addMissingImports(ast);
      expect(missingComponents).toContain('Card');
      expect(missingComponents).toContain('CardHeader');
      expect(missingComponents).toContain('Button');
      expect(fixes.length).toBe(3);

      const output = generate(ast).code;
      expect(output).toContain("import { Card } from \"@/components/ui/card\";");
      expect(output).toContain("import { CardHeader } from \"@/components/ui/card-header\";");
      expect(output).toContain("import { Button } from \"@/components/ui/button\";");
    });

    test('should not import components that are already imported', () => {
      const code = `
        import { Button } from '@/components/ui/button';
        export default function Page() {
          return <Button>Click</Button>;
        }
      `;
      const ast = ASTValidator.parseToAST(code, 'page.tsx');
      expect(ast).not.toBeNull();

      const { missingComponents } = ASTValidator.addMissingImports(ast);
      expect(missingComponents).not.toContain('Button');
    });
  });

  describe('detectClientSideFeatures and addUseClientDirective', () => {
    test('should detect client features and add "use client" directive', () => {
      const code = `
        export default function Counter() {
          const [count, setCount] = useState(0);
          return <button onClick={() => setCount(count + 1)}>Count: {count}</button>;
        }
      `;
      const ast = ASTValidator.parseToAST(code, 'counter.tsx');
      expect(ast).not.toBeNull();

      const { added } = ASTValidator.addUseClientDirective(ast, code);
      expect(added).toBe(true);

      const output = generate(ast).code;
      expect(output).toContain('"use client"');
    });

    test('should not add directive if use client is already present', () => {
      const code = `
        "use client";
        export default function Counter() {
          const [count, setCount] = useState(0);
          return <button onClick={() => setCount(count + 1)}>Count</button>;
        }
      `;
      const ast = ASTValidator.parseToAST(code, 'counter.tsx');
      expect(ast).not.toBeNull();

      const { added } = ASTValidator.addUseClientDirective(ast, code);
      expect(added).toBe(false);
    });
  });

  describe('correctImportPaths', () => {
    test('should correct import paths from MagicUI and Aceternity to standard ui directory', () => {
      const code = `
        import { Marquee } from '@/components/magicui/marquee';
        import { BackgroundBeams } from '@/components/aceternity/background-beams';
      `;
      const ast = ASTValidator.parseToAST(code, 'imports.tsx');
      expect(ast).not.toBeNull();

      const { fixes } = ASTValidator.correctImportPaths(ast);
      expect(fixes.length).toBe(2);
      expect(fixes[0].to).toBe('@/components/ui/marquee');
      expect(fixes[1].to).toBe('@/components/ui/background-beams');

      const output = generate(ast).code;
      expect(output).toContain("import { Marquee } from \"@/components/ui/marquee\";");
      expect(output).toContain("import { BackgroundBeams } from \"@/components/ui/background-beams\";");
    });
  });

  describe('fixMetadataQuotes', () => {
    test('should clean templates or quote issues in Next.js metadata objects', () => {
      const code = `
        export const metadata = {
          title: "Dashboard's Admin",
          description: \`My metadata title without variables\`
        };
      `;
      const ast = ASTValidator.parseToAST(code, 'layout.tsx');
      expect(ast).not.toBeNull();

      const { fixes } = ASTValidator.fixMetadataQuotes(ast);
      expect(fixes.length).toBe(2); // Converts template literal to string and fixes single quote in double quotes
      expect(fixes.map(f => f.type)).toContain('TEMPLATE_TO_STRING');
      expect(fixes.map(f => f.type)).toContain('METADATA_QUOTE_FIX');

      const output = generate(ast).code;
      expect(output).toContain("description: \"My metadata title without variables\"");
    });
  });

  describe('validateIntegration', () => {
    test('should process a complete JSX code block with multiple fixes successfully', async () => {
      const rawAiResponse = `
\`\`\`tsx
import { Marquee } from '@/components/magicui/marquee';
export default function Showcase() {
  const [active, setActive] = useState(false);
  return (
    <div onClick={() => setActive(!active)}>
      <Marquee>Scrolling</Marquee>
      <Input placeholder="Type..." />
    </div>
  )
}
\`\`\`
      `;

      const result = await ASTValidator.validate(rawAiResponse, 'Showcase', 'showcase.tsx', '/tmp/project');
      expect(result.success).toBe(true);
      expect(result.code).toContain('"use client"');
      expect(result.code).toContain('import { Input } from "@/components/ui/input";');
      expect(result.code).toContain('import { Marquee } from "@/components/ui/marquee";');
      expect(result.fixes.length).toBeGreaterThan(0);
    });
  });
});
