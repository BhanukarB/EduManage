import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as Handlebars from 'handlebars';
import * as path from 'path';

@Injectable()
export class EmailTemplateRenderer {
  private readonly compiledCache = new Map<string, Handlebars.TemplateDelegate>();
  private readonly assetCache = new Map<string, Buffer>();

  render(templateName: string, context: Record<string, unknown>): string {
    const compiled = this.getCompiledTemplate(templateName);
    return compiled(context);
  }

  loadAsset(fileName: string): Buffer | undefined {
    const cached = this.assetCache.get(fileName);
    if (cached) {
      return cached;
    }

    const candidates = [
      path.join(__dirname, 'assets', fileName),
      path.resolve(process.cwd(), 'src', 'modules', 'notifications', 'templates', 'assets', fileName),
      path.resolve(process.cwd(), 'backend', 'src', 'modules', 'notifications', 'templates', 'assets', fileName),
    ];

    const resolvedPath = candidates.find((candidate) => fs.existsSync(candidate));
    if (!resolvedPath) {
      return undefined;
    }

    const bytes = fs.readFileSync(resolvedPath);
    this.assetCache.set(fileName, bytes);
    return bytes;
  }

  private getCompiledTemplate(templateName: string): Handlebars.TemplateDelegate {
    const cached = this.compiledCache.get(templateName);
    if (cached) {
      return cached;
    }

    const fileName = templateName.endsWith('.hbs') ? templateName : `${templateName}.hbs`;
    const candidates = [
      path.join(__dirname, 'email', fileName),
      path.resolve(process.cwd(), 'src', 'modules', 'notifications', 'templates', 'email', fileName),
      path.resolve(process.cwd(), 'backend', 'src', 'modules', 'notifications', 'templates', 'email', fileName),
    ];

    const resolvedPath = candidates.find((candidate) => fs.existsSync(candidate));
    if (!resolvedPath) {
      throw new Error(`Email template "${fileName}" not found in: ${candidates.join(', ')}`);
    }

    const source = fs.readFileSync(resolvedPath, 'utf8');
    const compiled = Handlebars.compile(source);
    this.compiledCache.set(templateName, compiled);
    return compiled;
  }
}
