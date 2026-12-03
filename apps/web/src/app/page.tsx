import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

/** Page d'accueil provisoire (socle) : sera remplacée par le module d'authentification / redirection. */
export default function Accueil() {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-2xl">Diane</CardTitle>
          <CardDescription>Gestion des dossiers sociaux et suivi de l’accompagnement.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-muted-foreground text-sm">
            L’application est en cours de construction. Cette page provisoire confirme que le socle technique
            (export statique, thème, PWA) est en place.
          </p>
          <Button asChild>
            <a href="/connexion/">Se connecter</a>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
