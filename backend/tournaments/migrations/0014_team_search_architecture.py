from django.contrib.postgres.indexes import GinIndex
from django.contrib.postgres.operations import TrigramExtension
from django.contrib.postgres.search import SearchVectorField
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("tournaments", "0013_scoreevent"),
    ]

    operations = [
        TrigramExtension(),
        migrations.AddField(
            model_name="team",
            name="search_vector",
            field=SearchVectorField(blank=True, null=True),
        ),
        migrations.RunSQL(
            sql="""
                UPDATE tournaments_team
                SET search_vector = to_tsvector('simple', coalesce(name, '') || ' ' || coalesce(tag, ''));

                CREATE OR REPLACE FUNCTION tournaments_team_search_vector_update()
                RETURNS trigger AS $$
                BEGIN
                    NEW.search_vector := to_tsvector('simple', coalesce(NEW.name, '') || ' ' || coalesce(NEW.tag, ''));
                    RETURN NEW;
                END
                $$ LANGUAGE plpgsql;

                DROP TRIGGER IF EXISTS tournaments_team_search_vector_trigger ON tournaments_team;
                CREATE TRIGGER tournaments_team_search_vector_trigger
                BEFORE INSERT OR UPDATE OF name, tag
                ON tournaments_team
                FOR EACH ROW
                EXECUTE FUNCTION tournaments_team_search_vector_update();
            """,
            reverse_sql="""
                DROP TRIGGER IF EXISTS tournaments_team_search_vector_trigger ON tournaments_team;
                DROP FUNCTION IF EXISTS tournaments_team_search_vector_update();
            """,
        ),
        migrations.AddIndex(
            model_name="team",
            index=GinIndex(fields=["search_vector"], name="team_search_vector_gin_idx"),
        ),
        migrations.AddIndex(
            model_name="team",
            index=models.Index(fields=["captain", "-created_at"], name="team_captain_created_idx"),
        ),
        migrations.AddIndex(
            model_name="team",
            index=models.Index(fields=["tournament", "name"], name="team_tournament_name_idx"),
        ),
        migrations.AddIndex(
            model_name="team",
            index=GinIndex(fields=["name"], name="team_name_trgm_idx", opclasses=["gin_trgm_ops"]),
        ),
    ]
